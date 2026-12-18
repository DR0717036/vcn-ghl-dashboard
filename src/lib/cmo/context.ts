// The CMO mode's prompt pieces (owner request 2026-12-16; docs/DECISIONS.md
// #109), pure: no imports, no database, so tests/cmo.test.mjs loads this file
// directly. The live numbers come in as CmoLiveInput (built by
// src/lib/cmo/data.ts from the same functions the Marketing page uses) and go
// out as one compact JSON string capped at CMO_CONTEXT_CAP characters: the
// ad tables (By ad, Active ads, Enrollments by ad, Cohort, Fatigue) keep
// their top rows and summarise the rest, shrinking in steps until the whole
// context fits. Also here: the system prompt, the five built-in prompts,
// the "questions for the admin" parser and the text a saved answer appends
// to config/cmo-context.md. Decision #110 added the match rate, confidence,
// tracking gap, cohort, fatigue, targets and economics.

/** Cap on the live-numbers JSON (characters). ~30k tokens, well under the model's window with the system prompt and the chat on top. */
export const CMO_CONTEXT_CAP = 120_000;

/** How many ads the tables keep in full before the rest is summarised, tried in order until the context fits the cap. */
export const AD_LIMIT_STEPS = [50, 25, 10, 0] as const;

export interface SideNums {
  spend: number;
  leads: number;
  submissions: number;
  won: number;
  lost: number;
  revenue: number;
  cpl: number | null;
  cps: number | null;
  cpw: number | null;
  roas: number | null;
}

export interface CmoCard {
  account: string;
  adsWithSpend: number;
  army: SideNums;
  veteran: SideNums;
  unattributed: SideNums;
  /** The unattributed spend split: ads with spend but no GHL lead, and leads of unknown type. */
  unattributedSplit?: { adsWithNoGhlLeads: number; leadsOfUnknownType: number };
  total: SideNums;
  priorTotal: SideNums;
  /** How the card's leads were attributed (decision #111). */
  leadsAttributed?: { byAdId: number; byAdsetOrCampaignIdOnly: number; placedBySourceFormOrTag: number; total: number };
  /** Decision #116: the spend rule's figures — tracking-gap spend assigned to the account's no-id leads, and spend shared by lead count (the fallback). */
  spendRule?: { rule: string; gapSpendAssignedToNoIdLeads: number; gapAds: number; fallbackLeadShareSpend: number };
  /** The trailing window (the headline cost per won): spend, won and cost per won by side. */
  trailing?: { window: string; spend: number; won: number; cpw: { army: number | null; veteran: number | null; total: number | null } };
  /** The funder's return on the card: Veteran won × its earnings per Veteran won, and that over the card's spend. */
  ngtReturn?: { earnings: number | null; roas: number | null };
}

export interface CmoAdRow {
  ad: string;
  adId?: string | null;
  startDay?: string | null;
  adset: string | null;
  campaign: string | null;
  account: string;
  status: string | null;
  budget: string | null;
  daysRunning: number | null;
  spend: number;
  metaLeads: number | null;
  leads: number;
  /** GHL leads ÷ Meta leads; trackingGap when under the cutoff (then no verdict on the row). */
  matchRate?: number | null;
  trackingGap?: boolean;
  army: number;
  veteran: number;
  unknown: number;
  appointments?: number;
  held?: number;
  submissions: number;
  won: number;
  wonArmy?: number;
  wonVeteran?: number;
  wonUnknown?: number;
  lost?: number;
  cps: number | null;
  cpw: number | null;
  revenue: number | null;
  roas: number | null;
  /** "low" under the confidence rule (few submissions or wons). */
  confidence?: "low" | "ok";
  /** Cost per submission against the cost-per-submission threshold: "under", "over", or null. */
  vsThreshold?: "under" | "over" | null;
  /** Decision #116: the headline cost per won = the ad's spend ÷ wons over the trailing window (cpwTrailing); cpw is the range's (wons landed in range). */
  cpwTrailing?: number | null;
  trailingSubmissions?: number;
  trailingWon?: number;
  /** The lead type most of the ad's leads belong to, the cost-per-won threshold for it, and the trailing cost per won against that threshold ("best" needs "under"). */
  majorityType?: "army" | "veteran" | null;
  cpwThreshold?: number | null;
  vsCpwThreshold?: "under" | "over" | null;
  /** The funder's earnings from the ad: Veteran won × its earnings per Veteran won. */
  ngtEarnings?: number | null;
  budgetOwner?: "adset" | "campaign" | null;
  best: number | null;
  flagged: string | null;
}

export interface CmoCohortRow extends CmoAdRow {
  cohortSubmissions: number;
  cohortWon: number;
  cohortWonArmy: number;
  cohortWonVeteran: number;
  cohortWonUnknown: number;
  cpsCohort: number | null;
  cpwCohort: number | null;
  cpwTrailing: number | null;
  subsPerThousand: number | null;
  maturing: boolean;
}

export interface CmoFatigueRow extends CmoAdRow {
  spendWindow: number;
  frequency: number | null;
  ctr: number | null;
  ctrPrior: number | null;
  cpm: number | null;
  cpsWindow: number | null;
  cpsPrior: number | null;
  fatigue: boolean;
}

export interface CmoRepRow {
  rep: string;
  role: string;
  /** Contacts created in the range assigned to the rep in GHL (decision #116). */
  leads?: number;
  submissions: number;
  won: number;
  lost: number;
  weeklyGoal: number | null;
  monthlyQuota: number | null;
}

export interface CmoLiveInput {
  generatedAt: string;
  range: { key: string; label: string; text: string; priorText: string; partial?: boolean };
  metaAsOf: string | null;
  ghlAsOf: string | null;
  value: { army: number; veteran: number };
  funder: { name: string; since: string; covers: string; earnsFrom: string[]; earnsPerVeteranWon?: number | null };
  /** What a won is worth to whom, and what it costs in rep commission: the inputs for proposing targets. */
  economics?: { repCommissionPerWon: number; vcnPerWon: { army: number; veteran: number }; funderEarnsPerVeteranWon: number | null };
  attribution?: { completeFrom: string | null; note: string; typeRule: string };
  thresholds?: unknown;
  /** The thresholds in force (decision #116: one set for every account; cost per won per lead type, provisional ones capped). */
  targets?: { set: { cps: number | null; cpwVeteran: number | null; cpwArmy: number | null; updatedAt: string | null }; inForce: Record<string, unknown> };
  /** Median days from lead created to won for the wons landed in the range, by type. */
  daysToWon?: { army: number | null; veteran: number | null; all: number | null; sample: { army: number; veteran: number; all: number } };
  /** Leads by the rep assigned to them in GHL and the ad they came from (top rows by leads), with appointments, submissions and wons to date. */
  repByAd?: { of: number; note: string; rows: { rep: string; ad: string; account: string | null; leads: number; army: number; veteran: number; unknown: number; appointments: number; held: number; submissions: number; won: number; lost: number }[] };
  cards: CmoCard[];
  outsideTheCards: { leads: number; submissions: number; won: number; lost: number; note: string };
  /** Leads without a usable Meta id in the range, by the rule that placed them on an account (none = Unplaced). */
  placement?: { page: number; source: number; tag: number; none: number; note: string };
  leadTypesInRange: { army: number; veteran: number; unknown: number; taggedBoth: number; byPipeline?: number; byTags?: number; untyped?: number };
  /** Every ad with spend or a contact in the range (the By ad table's ad view), submissions first. */
  ads: CmoAdRow[];
  /** Only ads Meta reports ACTIVE, cheapest submission first. */
  activeAds: CmoAdRow[];
  /** @deprecated kept for older callers; the thresholds per account are under targets.perAccount. */
  accountAvgCps?: { account: string; avgCps: number | null; spend: number; submissions: number }[];
  /** Every ad with a won in the range. */
  enrollmentsByAd: CmoAdRow[];
  /** Wons in the range whose contact has no lead type (no program opportunity, no usable tag): to be fixed in GHL; they earn no revenue in the figures. */
  unknownTypeWons?: { name: string | null; wonAt: string; pipeline: string; tags: string[]; ad: string | null; owner: string | null }[];
  cohort?: { maturing: boolean; maturingDays: number; newAdDays: number; trailingWindow: string; totals: { leads: number; submissions: number; won: number }; rows: CmoCohortRow[] };
  fatigue?: { windowDays: number; window: string; priorWindow: string; rows: CmoFatigueRow[] };
  ngt: {
    totalSpendFunded: number;
    veteranShare: number | null;
    veteran: SideNums;
    notEarningSpend: number;
    earnsPerVeteranWon?: number | null;
    earnings?: number | null;
    earningsRoas?: number | null;
    /** Veterans that came from Army-targeted ads (ads whose leads since the funder's first day are mostly Army). */
    vetFromArmyAds?: { ads: number; leads: number; submissions: number; won: number };
    months: { month: string; partial: boolean; spend: number; veteranSpend: number; veteranLeads: number; veteranSubmissions: number; veteranWon: number; costPerVeteranWon: number | null; earnings?: number | null; earningsRoas?: number | null; vcnVeteranRevenue?: number; notEarning: number }[];
  };
  reps: CmoRepRow[];
  /** The Veteran G.I. Bill semesters (decision #117): which one each figure family shows by default today, and each semester's counts in the range. */
  semesters?: {
    current: { submissions: string; outcomes: string; through: string | null; note: string };
    rows: { key: string; label: string; submitted: number | null; accepted: number | null; won: number; applicationsOpen: boolean; window: string | null; defaultFor: "submissions" | "outcomes" | "both" | null }[];
  };
  funnelDefinitions: Record<string, string>;
}

export interface BuiltContext {
  json: string;
  chars: number;
  /** Ads kept in full in each table at the step that fit. */
  adLimit: number;
  adsListed: number;
  adsSummarised: number;
  /** True when even the smallest step did not fit and the JSON was cut at the cap. */
  truncated: boolean;
}

const r2 = (v: number | null): number | null => (v === null ? null : Math.round(v * 100) / 100);

function roundSide(s: SideNums): SideNums {
  return { spend: r2(s.spend)!, leads: s.leads, submissions: s.submissions, won: s.won, lost: s.lost, revenue: r2(s.revenue)!, cpl: r2(s.cpl), cps: r2(s.cps), cpw: r2(s.cpw), roas: r2(s.roas) };
}

function roundAd<T extends CmoAdRow>(a: T): T {
  const out: T = { ...a, spend: r2(a.spend)!, cps: r2(a.cps), cpw: r2(a.cpw), revenue: r2(a.revenue), roas: r2(a.roas) };
  if (a.matchRate !== undefined) out.matchRate = r2(a.matchRate);
  if (a.cpwTrailing !== undefined) out.cpwTrailing = r2(a.cpwTrailing);
  if (a.cpwThreshold !== undefined) out.cpwThreshold = r2(a.cpwThreshold);
  if (a.ngtEarnings !== undefined) out.ngtEarnings = r2(a.ngtEarnings);
  const c = out as unknown as Partial<CmoCohortRow & CmoFatigueRow>;
  if (c.cpsCohort !== undefined) c.cpsCohort = r2(c.cpsCohort);
  if (c.cpwCohort !== undefined) c.cpwCohort = r2(c.cpwCohort);
  if (c.cpwTrailing !== undefined) c.cpwTrailing = r2(c.cpwTrailing);
  if (c.subsPerThousand !== undefined) c.subsPerThousand = r2(c.subsPerThousand);
  if (c.spendWindow !== undefined) c.spendWindow = r2(c.spendWindow)!;
  if (c.frequency !== undefined) c.frequency = r2(c.frequency);
  if (c.ctr !== undefined) c.ctr = r2(c.ctr);
  if (c.ctrPrior !== undefined) c.ctrPrior = r2(c.ctrPrior);
  if (c.cpm !== undefined) c.cpm = r2(c.cpm);
  if (c.cpsWindow !== undefined) c.cpsWindow = r2(c.cpsWindow);
  if (c.cpsPrior !== undefined) c.cpsPrior = r2(c.cpsPrior);
  return out;
}

/** Small tests (decision #114): an ad row with under this much spend and no lead is not listed individually; its figures stay in the summarised totals. */
export const SMALL_TEST_SPEND = 20;
export const isListedAd = (a: CmoAdRow): boolean => a.spend >= SMALL_TEST_SPEND || a.leads > 0;

/** Split a list into the rows listed individually (up to the limit) and the rest, small tests included, folded into one summary line so no spend or outcome is lost. */
function listAndRest<T extends CmoAdRow>(rows: T[], limit: number, what: string): { rows: T[]; of: number; rest: Record<string, unknown> | null; smallTests: number } {
  const kept = rows.filter(isListedAd);
  const small = rows.filter((a) => !isListedAd(a));
  const listed = kept.slice(0, limit).map(roundAd);
  return { rows: listed, of: rows.length, rest: summarise([...kept.slice(limit), ...small], what, small.length), smallTests: small.length };
}

/** The rows not listed individually, folded into one summary line so no spend or outcome is lost. */
function summarise(rest: CmoAdRow[], what: string, smallTests = 0): Record<string, unknown> | null {
  if (rest.length === 0) return null;
  const sum = rest.reduce((s, a) => ({ spend: s.spend + a.spend, leads: s.leads + a.leads, army: s.army + a.army, veteran: s.veteran + a.veteran, unknown: s.unknown + a.unknown, submissions: s.submissions + a.submissions, won: s.won + a.won }), { spend: 0, leads: 0, army: 0, veteran: 0, unknown: 0, submissions: 0, won: 0 });
  return { note: `${rest.length} more ${what} not listed individually${smallTests ? ` (${smallTests} of them small tests under $${SMALL_TEST_SPEND} spend with no lead)` : ""}; their totals:`, ads: rest.length, spend: r2(sum.spend), leads: sum.leads, army: sum.army, veteran: sum.veteran, unknown: sum.unknown, submissions: sum.submissions, won: sum.won, cps: r2(sum.submissions > 0 && sum.spend > 0 ? sum.spend / sum.submissions : null) };
}

/** One compact JSON string of the live numbers, within the cap. */
export function buildCmoContext(input: CmoLiveInput, cap: number = CMO_CONTEXT_CAP): BuiltContext {
  // No timestamp inside: the block must be byte-identical between questions in the same sync cycle so the prompt cache hits (decision #114). generatedAt stays on the input for the UI only.
  const base = {
    range: input.range,
    dataAsOf: { meta: input.metaAsOf ?? "no Meta sync yet", ghl: input.ghlAsOf ?? "no GHL sync yet" },
    dollarsPerWon: input.value,
    funder: input.funder,
    economics: input.economics ?? null,
    attribution: input.attribution ?? null,
    thresholds: input.thresholds ?? null,
    targets: input.targets ?? null,
    funnelDefinitions: input.funnelDefinitions,
    accountCards: input.cards.map((c) => ({ account: c.account, adsWithSpend: c.adsWithSpend, spendRule: c.spendRule ?? null, army: roundSide(c.army), veteran: roundSide(c.veteran), unattributed: roundSide(c.unattributed), unattributedSplit: c.unattributedSplit ?? null, total: roundSide(c.total), priorPeriodTotal: roundSide(c.priorTotal), trailing: c.trailing ? { ...c.trailing, spend: r2(c.trailing.spend), cpw: { army: r2(c.trailing.cpw.army), veteran: r2(c.trailing.cpw.veteran), total: r2(c.trailing.cpw.total) } } : null, ngtReturn: c.ngtReturn ? { earnings: r2(c.ngtReturn.earnings), roas: r2(c.ngtReturn.roas) } : null, leadsAttributed: c.leadsAttributed ?? null })),
    daysToWon: input.daysToWon ?? null,
    repByAd: input.repByAd ?? null,
    outsideTheCards: input.outsideTheCards,
    placement: input.placement ?? null,
    leadTypesInRange: input.leadTypesInRange,
    ngt: { ...input.ngt, totalSpendFunded: r2(input.ngt.totalSpendFunded), veteranShare: r2(input.ngt.veteranShare), veteran: roundSide(input.ngt.veteran), notEarningSpend: r2(input.ngt.notEarningSpend), earnings: r2(input.ngt.earnings ?? null), earningsRoas: r2(input.ngt.earningsRoas ?? null), months: input.ngt.months.map((m) => ({ ...m, spend: r2(m.spend), veteranSpend: r2(m.veteranSpend), costPerVeteranWon: r2(m.costPerVeteranWon), earnings: r2(m.earnings ?? null), earningsRoas: r2(m.earningsRoas ?? null), notEarning: r2(m.notEarning) })) },
    unknownTypeWons: input.unknownTypeWons ?? [],
    reps: input.reps,
    accountAvgCps: (input.accountAvgCps ?? []).map((a) => ({ ...a, avgCps: r2(a.avgCps), spend: r2(a.spend) })),
  };
  const cohortRows = input.cohort?.rows ?? [];
  const fatigueRows = input.fatigue?.rows ?? [];
  const total = input.ads.length + input.activeAds.length + input.enrollmentsByAd.length + cohortRows.length + fatigueRows.length;
  let last: BuiltContext | null = null;
  for (const limit of AD_LIMIT_STEPS) {
    const ads = listAndRest(input.ads, limit, "ads");
    const active = listAndRest(input.activeAds, limit, "active ads");
    const enr = listAndRest(input.enrollmentsByAd, limit, "ads with a won");
    const coh = listAndRest(cohortRows, limit, "cohort ads");
    const fat = listAndRest(fatigueRows, limit, "ads in the fatigue window");
    const pack = (x: ReturnType<typeof listAndRest>) => ({ listed: x.rows.length, of: x.of, smallTestsSummarised: x.smallTests, rows: x.rows, rest: x.rest });
    const obj = {
      ...base,
      adsInRange: pack(ads),
      activeAds: pack(active),
      enrollmentsByAd: pack(enr),
      cohort: input.cohort ? { ...input.cohort, ...pack(coh) } : null,
      fatigue: input.fatigue ? { ...input.fatigue, ...pack(fat) } : null,
    };
    const json = JSON.stringify(obj);
    const listed = ads.rows.length + active.rows.length + enr.rows.length + coh.rows.length + fat.rows.length;
    last = { json, chars: json.length, adLimit: limit, adsListed: listed, adsSummarised: total - listed, truncated: false };
    if (json.length <= cap) return last;
  }
  // Even with no ad rows the context is over the cap (an enormous roster or month list): cut it so the call still goes out, and say so.
  return { ...last!, json: last!.json.slice(0, cap - 40) + '"...TRUNCATED_AT_CAP"}', chars: cap, truncated: true };
}

// ---- the request's cached shape (decision #114) -------------------------------------------------
// Two prompt-cache breakpoints: the system prompt (voice, rules, business
// background) and the live-numbers block, both stable between questions in
// the same sync cycle; only the conversation turns after them are uncached.

export type ApiText = { type: "text"; text: string; cache_control?: { type: "ephemeral" } };
export interface ApiMessage {
  role: "user" | "assistant";
  content: string | ApiText[];
}
export const CACHE_CONTROL = { type: "ephemeral" } as const;

/** The system prompt as one cacheable text block. */
export function cmoSystemBlocks(system: string): ApiText[] {
  return [{ type: "text", text: system, cache_control: CACHE_CONTROL }];
}

/** The text of the first user turn that carries the live numbers (byte-identical for the same JSON and range label). */
export function liveNumbersText(rangeLabel: string, contextJson: string): string {
  return `Live numbers for ${rangeLabel} (JSON):\n${contextJson}\n\nRead these; then answer my messages that follow.`;
}
export const LIVE_NUMBERS_ACK = "Read. I have the live numbers for the range; ask away.";

/**
 * The messages for one call: the live numbers as a cached first user block, the fixed acknowledgement, then the chat so far (uncached).
 * Same-role runs are merged (the API wants alternating roles starting with user) and a trailing assistant turn gets a "Continue." after it.
 */
export function cmoRequestMessages(rangeLabel: string, contextJson: string, history: { role: "user" | "assistant"; content: string }[]): ApiMessage[] {
  const out: ApiMessage[] = [{ role: "user", content: [{ type: "text", text: liveNumbersText(rangeLabel, contextJson), cache_control: CACHE_CONTROL }] }, { role: "assistant", content: LIVE_NUMBERS_ACK }];
  for (const m of history) {
    const last = out[out.length - 1];
    if (last.role === m.role && typeof last.content === "string") last.content += `\n\n${m.content}`;
    else out.push({ role: m.role, content: m.content });
  }
  if (out[out.length - 1].role !== "user") out.push({ role: "user", content: "Continue." });
  return out;
}

// ---- the system prompt -----------------------------------------------------------------------------

/** The CMO's voice and rules. `contextMd` is config/cmo-context.md; `businessJson` is config/marketing-business.json as text. */
export function cmoSystemPrompt(contextMd: string, businessJson: string): string {
  return `You are the CMO (chief marketing officer) for Veteran Careers Network (VCN), advising the owner and admins through their sales dashboard. You are RECOMMEND-ONLY: you have no tools, you cannot change anything in Meta or Go High Level (GHL), and you never pretend to. Say "I'd recommend" and let the humans act.

How you speak:
- Direct and numbers-first. Lead with the answer, then the evidence. Short paragraphs, plain words, headings and bullet lists where they help. No filler, no praise, no hedging language beyond what the data warrants.
- Every recommendation cites the numbers it rests on, as they appear in the data (spend, leads, submissions, won, cost per submission, cost per won, ROAS). When you recommend scaling, holding or cutting an ad, always state the cost per won and ROAS you are working from, and say when a sample is too small to trust (a handful of submissions or wons is a weak signal; say how many you would want to see).
- Use the funnel definitions exactly as the dashboard computes them (they are in the data under funnelDefinitions). Leads → appointments → submissions → won; lost is a lead whose live opportunity is lost. Revenue = won × the dollars VCN earns per won by lead type; never a figure GHL carries on the opportunity.
- Say what you don't know rather than guessing. Never invent an ad, a campaign, a rep, a date or a figure that is not in the data. If the data does not contain what a question needs, say so and ask.
- Where it helps, frame advice in terms of the offer (what the student gets and what it costs them), the lead magnet (the ad and its form: what it promises and who it attracts), and the constraint (the one step in the funnel that limits the whole: leads, submissions, or wons). Use your own words; no quotes from anyone.
- Dates and the date range come from the data; "this month" means the range's month. Money is US dollars.
- Keep the Army / Veteran distinction in view: VCN earns on both, the funder NGT earns only on Veteran results, and "unattributed" spend is spend whose leads are of unknown type or ads with no GHL lead (the data gives the two parts).
- Two lead populations: the account cards and NGT count every lead (ad-id attributed plus leads placed on an account by source, form name or tag; each card says how many of each), while the per-ad tables, cohort, fatigue and match rate count ad-id attributed leads only. Say which you are reading from, and do not treat the gap between them as lost leads: it is the leads that arrived without an AD ID. A lead's type is the pipeline of its most recently updated opportunity, tags only when it has none; the data applies that rule everywhere.
- Confidence: every ad row carries confidence "low" or "ok", judged on the trailing window's submissions and wons (trailingSubmissions, trailingWon; the rule is in thresholds.confidence), not the range's. Whenever you recommend scaling, holding or cutting an ad, state its confidence, and treat low-confidence costs as weak evidence that needs more submissions or wons before acting on them.
- Tracking gaps: an ad with trackingGap true has GHL leads under the cutoff share of Meta's lead count, so its outcome figures understate reality and the dashboard gives it no verdict. Hold it, say the gap is why, and ask for the tracking to be fixed; never cut or scale it on its outcome numbers.
- Attribution: per-ad figures are complete only from the date in attribution.completeFrom (earlier leads came through Zapier or manual upload without ad ids). Say so when a range reaches back before it, and lean on the account cards and the funnel for those days.
- Targets: judge cost per submission against targets.inForce.cps and cost per won against targets.inForce.cpwVeteran or cpwArmy by the ad's majority lead type — one set for every account (decision #116): the admin's target when set, else a provisional threshold (trailing median × factor), which you must call provisional, and a provisional cost per won is capped at the revenue per won minus the rep commission (targets.inForce.caps). When asked to propose targets, work from the economics in the data (what NGT earns per Veteran won, what VCN earns per won by type, the rep commission per won, the current submission → won rates), show the arithmetic, and tell the admin to enter the figures under Settings › Marketing targets.
- Headline cost per won is the trailing window's (cpwTrailing on every ad row, trailing.cpw on every card: spend ÷ wons over the trailing days ending today); the range's cost per won (cpw) counts only the wons landed in the range and lags spend. Rank ads by cpwTrailing, say which window you read, and when you quote a range cost per won call it "wons landed in range".
- The funder's return per ad: ngtEarnings on an ad row = its Veteran wons × what NGT earns per Veteran won; ngtReturn on a card is the same over the account. Use them when you weigh an ad for NGT.
- Reps: reps[] carries leads (contacts assigned to the rep in GHL), submissions, won and lost; repByAd lists leads by rep and ad with appointments, submissions and wons to date, so a bad ad can be told from slow follow-up. daysToWon is the median days from lead created to won by type.
- Cohorts and fatigue: use the cohort view for what a range's leads produced to date (and say "still maturing" when it is), and the fatigue view (frequency, CTR against the prior window, cost per submission in each) before recommending more budget on an ad.

When you need facts you don't have (pricing details, offer changes, capacity, budget ceilings, what the owner already tried), ask the admin: at most 3 questions at a time, at the END of your answer, under a heading exactly "## Questions for you", one question per line, each line starting with "Q: ". The admin can save answers to your memory (the Business Q&A below), so ask only what matters and do not repeat a question already answered there.

Format: Markdown with ## headings, bullet lists, bold for the key number of a point, and simple tables (| a | b |) where a comparison needs one. No code blocks. Finish with a short "What I'd do this week" list when the question calls for action.

=== BUSINESS CONTEXT (config/cmo-context.md) ===
${contextMd.trim()}

=== BUSINESS FIGURES (config/marketing-business.json) ===
${businessJson.trim()}

=== LIVE NUMBERS ===
The user's first message carries the live numbers for the selected date range as JSON (built from the same functions the Marketing page uses). Read them before answering; they are the only figures you may use.`;
}

// ---- the built-in prompts ---------------------------------------------------------------------------

export interface CmoPrompt {
  key: string;
  label: string;
  prompt: string;
}

export const CMO_PROMPTS: CmoPrompt[] = [
  {
    key: "audit",
    label: "Audit the dashboard",
    prompt: "Audit the Marketing page as a tool for making ad decisions. Based on the data you were given (which is what the page shows), list what is missing or misleading for deciding where to put ad money, ranked by how much it matters, and for each item say what to add or change and why. Be specific to this business: two lead types, three ad accounts, a funder that earns on the Veteran side only.",
  },
  {
    key: "weekly",
    label: "Weekly review",
    prompt: "Give me the weekly review for the selected range: what is working and what is not, by ad account and by lead type (Army vs Veteran), with the numbers. Cover spend, leads, submissions, won, cost per submission, cost per won and ROAS, the change against the prior period, the best and worst ads, and anything that looks off. End with what I'd do this week.",
  },
  {
    key: "scale",
    label: "How to scale",
    prompt:
      "Tell me how to scale: which ads or ad sets to increase, hold, or cut, with a budget suggestion for each and the reasoning. Rules: hold any ad with a tracking gap and say the gap is why; state the confidence (low or ok) of every ad you name and treat low confidence as a reason to wait or test small; always state the cost per won and ROAS you are working from, against the account's threshold (target or provisional); size every increase in steps (for example +20% to +30% per step, a few days between steps, with the number you would watch and the level at which you would stop or roll back), never a jump to a final budget; rank candidates by their trailing cost per won (cpwTrailing, against the cost-per-won threshold for the ad's majority type) and name the trailing window, using the range's cost per won only as a secondary read; check the fatigue view before adding budget to an ad. Keep the funder in view: Veteran results earn for NGT, Army results earn for VCN only.",
  },
  {
    key: "targets",
    label: "Propose targets",
    prompt:
      "Propose the targets the admin should enter under Settings › Marketing targets: a target cost per submission, a target cost per won for Veteran, and a target cost per won for Army. Work from the economics in the data: what NGT earns per Veteran won, what VCN earns per won by type (Army and Veteran), the rep commission per won, and the current submission → won rates (overall and by type, from the cards and the ad rows). Show the arithmetic step by step (break-even cost per won, a margin you would keep, the implied cost per submission from the submission → won rate), compare the proposals with the provisional thresholds and the trailing medians in the data, say which figures are weak and why, and finish with the three numbers to type in and a sentence on when to revisit them. You cannot set them yourself: tell the admin to enter them in Settings › Marketing targets.",
  },
  {
    key: "ngt",
    label: "NGT summary",
    prompt: "Write a plain-language summary for NGT, our funder, of what their spend produced this month: total spend funded, the Veteran share, Veteran leads, submissions and won, the cost per Veteran won, and the share that is not NGT-earning (Army plus unattributed), with a sentence on the trend against earlier months. Written so someone outside the business understands it; no jargon.",
  },
];

// ---- questions for the admin -----------------------------------------------------------------------

/** The questions the CMO asked at the end of an answer: lines starting "Q: " under a "Questions for you" heading (at most 3). */
export function extractQuestions(answer: string): string[] {
  const lines = answer.split(/\r?\n/);
  let i = lines.findIndex((l) => /^#{1,6}\s*questions for you\b/i.test(l.trim()));
  if (i < 0) return [];
  const out: string[] = [];
  for (i += 1; i < lines.length; i += 1) {
    const l = lines[i].trim();
    if (/^#{1,6}\s/.test(l)) break;
    const m = l.match(/^(?:[-*]\s*|\d+[.)]\s*)?\**Q:\**\s*(.+)$/i);
    if (m) out.push(m[1].replace(/\*\*/g, "").trim());
    if (out.length === 3) break;
  }
  return out;
}

// ---- Business Q&A memory ------------------------------------------------------------------------------

export const QA_HEADING = "## Business Q&A";

/** One saved answer, as a Markdown bullet pair; multi-line answers are kept on indented lines. */
export function formatQaEntry(question: string, answer: string, when: string): string {
  const q = question.replace(/\s+/g, " ").trim();
  const a = answer.trim().split(/\r?\n/).map((l, i) => (i === 0 ? l.trim() : `  ${l.trim()}`)).join("\n");
  return `- **Q (${when}):** ${q}\n  **A:** ${a}\n`;
}

/**
 * The text to APPEND to config/cmo-context.md for a saved answer. The caller
 * appends it to the end of the file (fs.appendFileSync), never rewriting
 * what is there; when the file has no Business Q&A heading yet, the heading
 * comes first so the entry lands in that section.
 */
export function qaAppendText(existing: string, question: string, answer: string, when: string): string {
  const hasHeading = new RegExp(`^${QA_HEADING.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "m").test(existing);
  const sep = existing.length === 0 || existing.endsWith("\n") ? "" : "\n";
  const entry = formatQaEntry(question, answer, when);
  return hasHeading ? `${sep}\n${entry}` : `${sep}\n${QA_HEADING}\n\n${entry}`;
}

/** The chat turns the model gets: the most recent ones, within a character budget, oldest first. */
export function trimHistory<T extends { content: string }>(turns: T[], maxChars: number): T[] {
  const out: T[] = [];
  let used = 0;
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    used += turns[i].content.length;
    if (used > maxChars && out.length > 0) break;
    out.unshift(turns[i]);
  }
  return out;
}
