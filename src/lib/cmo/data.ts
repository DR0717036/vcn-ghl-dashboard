// The live numbers the CMO mode sees (owner request 2026-12-16;
// docs/DECISIONS.md #109, #110): the same functions the Marketing page
// renders (split cards, the unified ad rows behind By ad / Active ads /
// Enrollments by ad, the cohort and fatigue views, NGT) plus the rep funnel
// (submissions → won → lost per rep), the thresholds in force and the
// economics, shaped for src/lib/cmo/context.ts. Reads the local cache only;
// never GHL or Meta.

import { fmtDateTime, fmtRangeShort, nyDayKey, type DateRange } from "@/lib/dates";
import { getDb, getState, lastSuccessfulSync } from "@/lib/db";
import { goalFor } from "@/lib/goals";
import { mappingConfig, semesterDefaults, semesterDefaultsText, semesters } from "@/lib/mapping-config";
import { businessConfig } from "@/lib/marketing/business";
import { marketingConfig } from "@/lib/marketing/config";
import { LEAD_TYPE_RULE_TEXT } from "@/lib/marketing/leadType";
import { adTable, cohortByAd, fatigueByAd, hierarchy, ngtData, repByAd, splitCards, thresholdText, unknownTypeSpend, type AccountCard } from "@/lib/marketing/outcomes";
import type { Threshold } from "@/lib/marketing/rules";
import { type SideFigures, type SideMetrics } from "@/lib/marketing/split";
import type { AdTableRow } from "@/lib/marketing/tableRows";
import { wonEventsBetween } from "@/lib/commission";
import { activeReps, monthlyQuotaFor, repSettingsOn, type Rep } from "@/lib/reps";
import { submissionLedger } from "@/lib/submissions";
import { wonListFor } from "@/lib/wonCards";
import { computeMilestoneByKey } from "@/lib/milestones";
import { CORE_SYNC_KIND } from "@/lib/sync/core";
import type { CmoAdRow, CmoCard, CmoCohortRow, CmoFatigueRow, CmoLiveInput, CmoRepRow, SideNums } from "./context";

const side = (f: SideFigures, m: SideMetrics): SideNums => ({ spend: f.spend, leads: f.leads, submissions: f.submissions, won: f.won, lost: f.lost, revenue: f.revenue, cpl: m.cpl, cps: m.cps, cpw: m.cpw, roas: m.roas });

function card(c: AccountCard): CmoCard {
  return {
    account: c.label,
    adsWithSpend: c.adsWithSpend,
    army: side(c.split.army, c.metrics.army),
    veteran: side(c.split.veteran, c.metrics.veteran),
    unattributed: side(c.split.unattributed, { cpl: null, cps: null, cpw: null, roas: null }),
    unattributedSplit: { adsWithNoGhlLeads: c.split.noLeadSpend, leadsOfUnknownType: unknownTypeSpend(c.split) },
    total: side(c.split.total, c.metrics.total),
    priorTotal: side(c.prev.total, c.prevMetrics.total),
    leadsAttributed: { byAdId: c.attributed.adLevel, byAdsetOrCampaignIdOnly: c.attributed.coarse, placedBySourceFormOrTag: c.attributed.placed, total: c.split.total.leads },
    spendRule: { rule: "spend by ad; tracking-gap spend assigned to no-id leads", gapSpendAssignedToNoIdLeads: c.split.gapSpend, gapAds: c.split.gapAds, fallbackLeadShareSpend: c.split.fallbackSpend },
    trailing: { window: c.trailing.windowText, spend: c.trailing.split.total.spend, won: c.trailing.split.total.won, cpw: { army: c.trailing.metrics.army.cpw, veteran: c.trailing.metrics.veteran.cpw, total: c.trailing.metrics.total.cpw } },
    ngtReturn: c.ngt,
  };
}

const thresholdOut = (t: Threshold) => ({ value: t.value, source: t.source, text: thresholdText(t), capped: Boolean(t.capped), cap: t.cap ?? null, adsBehindIt: t.sample });

/** Won and lost per credited rep for contacts/opportunities in the range: won = first won event per opportunity (the Became Won rule), lost = leads created in the range whose live opportunity is lost, by that opportunity's owner. */
function repOutcomes(range: DateRange): { won: Map<string, number>; lost: Map<string, number> } {
  const won = new Map<string, number>();
  for (const w of wonEventsBetween(range.start, range.end)) won.set(w.userId ?? "", (won.get(w.userId ?? "") ?? 0) + 1);
  const army = mappingConfig.programs.army.pipelineId;
  const vet = mappingConfig.programs.veteran.pipelineId;
  const rows = getDb()
    .prepare(
      `SELECT o.contact_id, o.pipeline_id, o.status, COALESCE(o.assigned_to, '') AS assigned_to, COALESCE(o.updated_at, '') AS updated_at
         FROM opportunities o JOIN contacts c ON c.id = o.contact_id
        WHERE o.missing_since IS NULL AND c.date_added >= ? AND c.date_added < ?`,
    )
    .all(range.start.toISOString(), range.end.toISOString()) as unknown as { contact_id: string; pipeline_id: string; status: string; assigned_to: string; updated_at: string }[];
  const chosen = new Map<string, { program: boolean; updated: string; status: string; owner: string }>();
  for (const r of rows) {
    const program = r.pipeline_id === army || r.pipeline_id === vet;
    const cur = chosen.get(r.contact_id);
    if (!cur || (program && !cur.program) || (program === cur.program && r.updated_at > cur.updated)) chosen.set(r.contact_id, { program, updated: r.updated_at, status: r.status, owner: r.assigned_to });
  }
  const lost = new Map<string, number>();
  for (const c of chosen.values()) if (c.status === "lost") lost.set(c.owner, (lost.get(c.owner) ?? 0) + 1);
  return { won, lost };
}

/** Submissions → won → lost per rep on the roster for the range, with the rep's weekly goal and monthly quota. */
export function repFunnel(range: DateRange): CmoRepRow[] {
  const reps: Rep[] = activeReps(range);
  const subs = new Map<string, number>();
  for (const e of submissionLedger(range.start, range.end)) subs.set(e.userId ?? "", (subs.get(e.userId ?? "") ?? 0) + 1);
  const { won, lost } = repOutcomes(range);
  const leads = new Map<string, number>();
  for (const r of getDb().prepare(`SELECT COALESCE(assigned_to, '') AS u, COUNT(*) AS n FROM contacts WHERE date_added >= ? AND date_added < ? GROUP BY COALESCE(assigned_to, '')`).all(range.start.toISOString(), range.end.toISOString()) as unknown as { u: string; n: number }[]) leads.set(r.u, r.n);
  const goal = goalFor("programSubmissions", range);
  const day = nyDayKey(new Date(range.end.getTime() - 1));
  const rows: CmoRepRow[] = reps.map((r) => {
    const s = repSettingsOn(r, day);
    const manager = s.role === "manager";
    const q = monthlyQuotaFor(r, range.start, range.fullEnd);
    const g = goal?.perRep[r.userId];
    return {
      rep: r.name,
      role: manager ? "manager" : s.kpiMultiplier < 1 ? "part-time" : "full-time",
      leads: leads.get(r.userId) ?? 0,
      submissions: subs.get(r.userId) ?? 0,
      won: won.get(r.userId) ?? 0,
      lost: lost.get(r.userId) ?? 0,
      weeklyGoal: manager || !g ? null : Math.round(g.rate * 100) / 100,
      monthlyQuota: manager ? null : q.full,
    };
  });
  const known = new Set(reps.map((r) => r.userId));
  const other = { leads: 0, submissions: 0, won: 0, lost: 0 };
  for (const [id, v] of leads) if (!known.has(id)) other.leads += v;
  for (const [id, v] of subs) if (!known.has(id)) other.submissions += v;
  for (const [id, v] of won) if (!known.has(id)) other.won += v;
  for (const [id, v] of lost) if (!known.has(id)) other.lost += v;
  if (other.leads || other.submissions || other.won || other.lost) rows.push({ rep: "Not a current rep (former reps, unassigned, admins)", role: "other", ...other, weeklyGoal: null, monthlyQuota: null });
  return rows.sort((a, b) => b.submissions - a.submissions || b.won - a.won || a.rep.localeCompare(b.rep));
}

/** The Veteran semesters for the CMO (decision #117): the defaults in force today and each semester's submitted / accepted / won inside the range. */
function semesterBlock(range: DateRange, now: Date): NonNullable<CmoLiveInput["semesters"]> {
  const d = semesterDefaults(now);
  const rows = semesters().map((s) => {
    const defaultFor = d.submissions.key === s.key && d.outcomes.key === s.key ? ("both" as const) : d.submissions.key === s.key ? ("submissions" as const) : d.outcomes.key === s.key ? ("outcomes" as const) : null;
    const window = s.submissionsClosed ? `applications closed ${s.submissionsClosed}` : s.submissionsFrom ? `applications since ${s.submissionsFrom}` : null;
    return {
      key: s.key,
      label: s.label,
      submitted: computeMilestoneByKey(s.submittedKey, range)?.achieved ?? null,
      accepted: computeMilestoneByKey(s.acceptedKey, range)?.achieved ?? null,
      won: wonListFor(range, "veteran", s).length,
      applicationsOpen: !s.submissionsClosed || nyDayKey(now) <= s.submissionsClosed,
      window,
      defaultFor,
    };
  });
  return { current: { submissions: d.submissions.key, outcomes: d.outcomes.key, through: d.through, note: semesterDefaultsText(d) }, rows };
}

const FUNNEL_DEFINITIONS: Record<string, string> = {
  leads: "Contacts created in the range (by contact id). A lead belongs to an ad when the contact carries that ad's AD ID (Adset ID, then Campaign ID, when the AD ID is missing). A contact with no usable Meta id is placed on an ad account for the cards by its source's page name, its Zapier source / form name, or its tag (config/marketing.json placement); one no rule can place is 'Unplaced'. Such contacts are outside the per-ad tables but inside the cards (when placed) and the funnel totals. Most leads before the attribution-complete date have no AD ID.",
  leadType: LEAD_TYPE_RULE_TEXT,
  spendSplit: "Per ad account (the cards and NGT), spend by ad (decision #116): an ad's spend goes to the types of its own ad-id attributed GHL leads; a tracking-gap ad (Meta reports leads, GHL id-leads under the cutoff share) has its spend assigned to the account's no-id leads (placed by source / form / tag, or known only to an ad set or campaign) by those leads' type shares, in proportion to each gap ad's Meta lead count (spendRule.gapSpendAssignedToNoIdLeads); an ad with spend and no lead at all is unattributed, and so is the unknown-type leads' share. Lead-count share over every lead is used only when an account has no-id leads but no tracking-gap ad (spendRule.fallbackLeadShareSpend). Revenue per won follows the same rule.",
  trailing: "cpwTrailing (ad rows) and trailing.cpw (cards) = spend ÷ wons over the trailing window (thresholds.trailingDays, ending today): the headline cost per won. cpw = the range's spend ÷ the wons landed in the range (lags spend). confidence and the best badges read the trailing window.",
  submissions: "The first entry per contact into CA 101 Submitted (Army CA) or an IAU App Submitted stage (Veteran G.I. Bill, any semester) inside the range, credited to the opportunity owner at the time.",
  semesters: "semesters.rows gives each Veteran G.I. Bill semester's IAU App Submitted / Accepted / Enrolled Won inside the range. A won recorded in a 'Claimed NGT Won <semester>' stage (a contact NGT has already paid for) is Enrolled Won for that semester; a contact won in Enrolled Won and then moved to Claimed counts once. A submission, acceptance or won belongs to the semester its GHL stage names, never to a date window; a contact with markers in both Spring Sessions belongs to the one of its most recent stage change. semesters.current names the default semester per figure family today: IAU App Submitted figures default to current.submissions; Accepted and Enrolled Won default to current.outcomes through the day current.through, then switch. Quotas and the rep funnel count every semester once per contact.",
  won: "The first time an opportunity in a program pipeline reached status won inside the range (a count, by opportunity id).",
  lost: "A lead created in the range whose live opportunity (program pipelines first, latest updated) has status lost.",
  appointments: "appointments = appointments booked (not deleted, any status) for the leads in the row; held = those marked showed.",
  costPer: "cost per lead / submission / won = that side's spend divided by its count; null when the side has no spend or no count.",
  revenue: "won x the dollars VCN earns per won for the lead type (dollarsPerWon); unknown-type wons earn nothing here. ROAS = revenue / spend.",
  matchRate: "matchRate = GHL leads carrying the ad's id ÷ Meta's own lead count for the ad. trackingGap = true when it is under the cutoff (thresholds.trackingGapBelow): the ad's leads are not reaching GHL with their ids, so its outcome figures understate reality and it carries no flagged/best verdict. Hold such an ad; do not cut or scale it on its outcome numbers.",
  confidence: "confidence = 'low' when the ad has fewer submissions or fewer wons over the trailing window (trailingSubmissions, trailingWon) than thresholds.confidence asks for; treat low-confidence costs as weak evidence and say so whenever you use them.",
  attribution: "Per-ad attribution is complete only from attribution.completeFrom; earlier leads arrived via Zapier or manual upload without ad ids, so per-ad figures before that date are incomplete, not a tracking failure.",
  activeAds: "Only ads Meta reports with effective_status ACTIVE, cheapest trailing cost per won first; best = the three cheapest trailing costs per won at or under the cost-per-won threshold for the ad's majority lead type (vsCpwThreshold 'under', no tracking gap); flagged = no submission with spend above thresholds.flagSpendMultiple x that threshold (no tracking gap).",
  targets: "targets.inForce gives the thresholds in force, one set for every ad account: cps (cost per submission), cpwVeteran and cpwArmy (cost per won by lead type) — the admin's target when set (source 'target'), else the provisional value = the trailing median per ad × the factor (source 'provisional'), a provisional cost per won capped at the revenue per won minus the rep commission (caps). An ad's cps is judged against cps; its cpwTrailing against the threshold for its majorityType.",
  ngtPerAd: "ngtEarnings on an ad row = its Veteran wons in the range × the funder's earnings per Veteran won; ngtReturn on a card = the same for the account, and its ROAS over the account's spend. ngt.vetFromArmyAds = Veterans (leads, submissions, wons) that came from ads whose leads are mostly Army since the funder's first day.",
  repByAd: "repByAd rows = leads created in the range by the rep assigned to them in GHL and the ad they came from, with appointments booked / held, submissions and wons to date and lost: a bad ad shows across reps, slow follow-up shows for one rep across ads. reps[].leads = contacts created in the range assigned to the rep.",
  daysToWon: "daysToWon = median days from a lead's creation to its won, by lead type, for the wons landed in the range (the cohort view has the same for its wons to date).",
  cohort: "cohort = the leads created in the range, followed to today: their submissions and wons to date (not only inside the range), cost per submission / won on the range's spend, the ad's trailing cost per won, and submissions per $1,000 for ads younger than the new-ad limit. maturing = true means the cohort is under the maturing age and its figures will still rise.",
  fatigue: "fatigue rows compare the last window (thresholds.fatigue.windowDays) with the window before, per ad: frequency, CTR, CPM and cost per submission in each; fatigue = true when frequency is above the limit and CTR fell more than the cutoff.",
  priorPeriod: "The comparable previous period: the same elapsed portion of the period before (e.g. Dec 1-16 vs Nov 1-16). On a range still in progress the won, revenue and ROAS changes are early.",
  ngt: "Spend funded = every connected ad account's ad-level spend since the funder's first day; the Veteran share is the Veteran part of the spend split; 'not NGT-earning' = Army + unattributed. ngt.earnings = Veteran won x the funder's earnings per Veteran won; ngt.earningsRoas = that ÷ all spend funded (the funder pays for all of it).",
};

function toAd(r: AdTableRow): CmoAdRow {
  return {
    ad: r.name,
    adId: r.id,
    startDay: r.startDay,
    adset: r.adsetName,
    campaign: r.campaignName,
    account: r.accountLabel ?? r.page ?? "—",
    status: r.status,
    budget: r.budget,
    daysRunning: r.daysRunning,
    spend: r.spend ?? 0,
    metaLeads: r.metaLeads,
    leads: r.leads,
    matchRate: r.matchRate,
    trackingGap: r.trackingGap,
    army: r.army,
    veteran: r.veteran,
    unknown: r.unknown,
    appointments: r.appointments,
    held: r.held,
    submissions: r.submissions,
    won: r.won,
    wonArmy: r.wonArmy,
    wonVeteran: r.wonVeteran,
    wonUnknown: r.wonUnknown,
    lost: r.lost,
    cps: r.cps,
    cpw: r.cpw,
    revenue: r.revenue,
    roas: r.roas,
    confidence: r.confidence,
    vsThreshold: r.vsTarget,
    cpwTrailing: r.cpwTrailing ?? null,
    trailingSubmissions: r.trailingSubmissions ?? 0,
    trailingWon: r.trailingWon ?? 0,
    majorityType: r.majorityType ?? null,
    cpwThreshold: r.cpwTarget ?? null,
    vsCpwThreshold: r.vsCpwTarget ?? null,
    ngtEarnings: r.ngtEarnings ?? null,
    budgetOwner: r.budgetOwner ?? null,
    best: r.best,
    flagged: r.flagged ? r.flagReason : null,
  };
}

/** Everything the CMO sees for a range. */
export function cmoLiveInput(range: DateRange, now: Date = new Date()): CmoLiveInput {
  const cfg = marketingConfig();
  const biz = businessConfig();
  const h = hierarchy();
  const cards = splitCards(range, cfg, biz, h, now);
  const table = adTable(range, now, cfg, biz, h);
  const cohort = cohortByAd(range, now, table, cfg, biz, h);
  const fatigue = fatigueByAd(range, now, table, cfg, biz, h);
  const ngt = ngtData(now, cfg, biz, h);
  const rba = repByAd(range, now, table, h);
  const metaAsOf = getState("meta:last_ok_at");
  const ghl = lastSuccessfulSync(CORE_SYNC_KIND);
  const adRows: CmoAdRow[] = table.views.ad
    .filter((r) => r.level === "ad" || r.leads > 0 || (r.spend ?? 0) > 0)
    .map((r) => ({ ...toAd(r), ad: r.level === "ad" ? r.name : `${r.name} (${r.level === "group" ? "no Meta id on the contact; tag/source only" : `known only to its ${r.level}`})` }));
  const cohortRows: CmoCohortRow[] = cohort.rows.map((r) => ({ ...toAd(r), cohortSubmissions: r.cohortSubmissions ?? 0, cohortWon: r.cohortWon ?? 0, cohortWonArmy: r.cohortWonArmy ?? 0, cohortWonVeteran: r.cohortWonVeteran ?? 0, cohortWonUnknown: r.cohortWonUnknown ?? 0, cpsCohort: r.cps, cpwCohort: r.cpw, cpwTrailing: r.cpwTrailing ?? null, subsPerThousand: r.subsPerThousand ?? null, maturing: Boolean(r.maturing) }));
  const fatigueRows: CmoFatigueRow[] = fatigue.rows.map((r) => ({ ...toAd(r), spendWindow: r.spendWindow ?? 0, frequency: r.frequency ?? null, ctr: r.ctr ?? null, ctrPrior: r.ctrPrior ?? null, cpm: r.cpm ?? null, cpsWindow: r.cpsWindow ?? null, cpsPrior: r.cpsPrior ?? null, fatigue: Boolean(r.fatigue) }));
  const all = cards.all;
  return {
    generatedAt: fmtDateTime(now),
    range: { key: range.key, label: range.label, text: fmtRangeShort(range.start, range.end, true), priorText: fmtRangeShort(range.prevStart, range.prevEnd, true), partial: range.partial },
    metaAsOf: metaAsOf ? fmtDateTime(metaAsOf) : null,
    ghlAsOf: ghl?.finished_at ? fmtDateTime(ghl.finished_at) : null,
    value: { army: biz.enrollmentValue.army, veteran: biz.enrollmentValue.veteran },
    funder: { name: biz.funder.name, since: biz.funder.since, covers: biz.funder.covers, earnsFrom: biz.funder.earnsFrom, earnsPerVeteranWon: biz.funder.earnsPerWon.veteran },
    economics: { repCommissionPerWon: biz.economics.repCommissionPerWon, vcnPerWon: biz.enrollmentValue, funderEarnsPerVeteranWon: biz.funder.earnsPerWon.veteran },
    attribution: { completeFrom: biz.attributionCompleteFrom, note: table.attributionNote, typeRule: LEAD_TYPE_RULE_TEXT },
    thresholds: biz.thresholds,
    targets: {
      set: { cps: table.thresholds.targets.cps, cpwVeteran: table.thresholds.targets.cpwVeteran, cpwArmy: table.thresholds.targets.cpwArmy, updatedAt: table.thresholds.targets.updatedAt },
      inForce: { window: table.thresholds.windowText, factor: table.thresholds.factor, cps: thresholdOut(table.thresholds.cps), cpwVeteran: thresholdOut(table.thresholds.cpwVeteran), cpwArmy: thresholdOut(table.thresholds.cpwArmy), caps: table.thresholds.caps, note: "One set for every ad account (decision #116). A provisional cost-per-won threshold is capped at the revenue per won minus the rep commission." },
    },
    daysToWon: cards.daysToWon,
    repByAd: { of: rba.rows.length, note: "Leads created in the range by the rep assigned to them in GHL (else the owner of the lead's live opportunity; 'Unassigned' when neither) and the ad they came from; appointments, submissions and wons are to date. Top 50 rows by leads.", rows: rba.rows.slice(0, 50).map((r) => ({ rep: r.rep, ad: r.ad, account: r.account, leads: r.leads, army: r.army, veteran: r.veteran, unknown: r.unknown, appointments: r.appointments, held: r.held, submissions: r.submissions, won: r.won, lost: r.lost })) },
    cards: [...cards.accounts.map(card), { ...card(all), account: "All accounts" }],
    outsideTheCards: { ...cards.outside, note: "Unplaced: leads, submissions, won and lost in the range on contacts with no usable Meta id that no placement rule (page name in the source, Zapier source / form name, tag) could put on an ad account. In the funnel totals, outside the cards and the ad tables, no share of spend; never guessed onto an ad." },
    placement: { ...cards.placement, note: "How the range's leads WITHOUT a usable Meta ad id were placed on an ad account for the cards: by the Facebook page named in their source, by their Zapier source / form name, by their tag, or not at all (none = Unplaced). Leads with an AD ID need no placement. The per-ad tables (adsInRange, activeAds, enrollmentsByAd, cohort, fatigue) and the match rate count ad-id attributed leads only, so the cards carry more leads than the tables." },
    leadTypesInRange: { army: cards.coverage.army, veteran: cards.coverage.veteran, unknown: cards.coverage.unknown, taggedBoth: cards.coverage.taggedBoth, byPipeline: cards.coverage.byPipeline, byTags: cards.coverage.byTags, untyped: cards.coverage.untyped },
    ads: adRows,
    activeAds: table.active.map(toAd),
    enrollmentsByAd: table.enrollments.map(toAd),
    unknownTypeWons: table.unknownWons.map((w) => ({ name: w.name, wonAt: w.wonAt, pipeline: w.pipeline, tags: w.tags, ad: w.adName, owner: w.owner })),
    cohort: { maturing: cohort.maturing, maturingDays: cohort.maturingDays, newAdDays: cohort.newAdDays, trailingWindow: cohort.trailingText, totals: cohort.totals, rows: cohortRows },
    fatigue: { windowDays: fatigue.windowDays, window: fatigue.windowText, priorWindow: fatigue.priorText, rows: fatigueRows },
    ngt: {
      totalSpendFunded: ngt.total.total.spend,
      veteranShare: ngt.veteranShare,
      veteran: side(ngt.total.veteran, ngt.metrics.veteran),
      notEarningSpend: ngt.notEarningSpend,
      earnsPerVeteranWon: ngt.earnsPerWon,
      earnings: ngt.earnings,
      earningsRoas: ngt.earningsRoas,
      vetFromArmyAds: ngt.vetFromArmyAds,
      months: ngt.months.map((m) => ({ month: m.label, partial: m.partial, spend: m.split.total.spend, veteranSpend: m.split.veteran.spend, veteranLeads: m.split.veteran.leads, veteranSubmissions: m.split.veteran.submissions, veteranWon: m.split.veteran.won, costPerVeteranWon: m.metrics.veteran.cpw, earnings: m.earnings, earningsRoas: m.earningsRoas, vcnVeteranRevenue: m.split.veteran.revenue, notEarning: m.split.army.spend + m.split.unattributed.spend })),
    },
    reps: repFunnel(range),
    semesters: semesterBlock(range, now),
    funnelDefinitions: FUNNEL_DEFINITIONS,
  };
}
