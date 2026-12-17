// The Army vs Veteran split, the per-account cards, every per-ad table (By
// ad, Active ads, Enrollments by ad, Funnel per ad, Cohort, Fatigue, the
// rep-by-ad breakout), the NGT (funder) section and the month-to-date
// figures for the emails (owner requests 2026-12-16 and 2026-12-17;
// docs/DECISIONS.md #108, #110). Reads the local cache only: contacts (with
// the Meta ids the sync stores), their live opportunities (for the lead type
// and for Lost), appointments, the submission ledger, the won events and the
// Meta tables. Nothing here calls GHL or Meta.
//
// One computation feeds everything: adOutcomes() joins every contact in a
// window to its Meta ad (src/lib/marketing/adjoin.ts: AD ID, then Adset ID,
// then Campaign ID, then the tag/source campaign), types it (pipeline first,
// tags as the fallback: src/lib/marketing/rules.ts) and counts its outcomes.
// The tables are views of that one result, so the same ad shows the same
// leads, type split, submissions and wons in every table; /api/admin/reconcile
// checks it. The split arithmetic is src/lib/marketing/split.ts.

import { getDb } from "@/lib/db";
import { addDays, fmtRangeShort, nyDayKey, parseNyDay, resolveRange, type DateRange } from "@/lib/dates";
import { wonEventsBetween, type WonLine } from "@/lib/commission";
import { mappingConfig } from "@/lib/mapping-config";
import { maskAccountId } from "@/lib/meta/env";
import { metaAccountsList } from "@/lib/meta/store";
import { salesReps } from "@/lib/reps";
import { submissionLedger, type LedgerEntry } from "@/lib/submissions";
import { joinContact, pageFromSource, rowKeyFor, type AdIndex, type Attribution, type ViewLevel } from "@/lib/marketing/adjoin";
import { attributionNote, businessConfig, type BusinessConfig } from "@/lib/marketing/business";
import { accountConfig, groupForContact, marketingConfig, type MarketingConfig } from "@/lib/marketing/config";
import { accountDisplay, cpmOf, ctrOf, dayKeysOf, freqOf, metaByObject, NO_GROUP, NO_GROUP_LABEL, type ObjTotals } from "@/lib/marketing/data";
import { contactTypes, parseTags, programPipelines, type TypeResult } from "@/lib/marketing/leadType";
import { ageDays, capThreshold, cohortMaturing, confidenceOf, disambiguateNames, effectiveThreshold, fatigueOf, majorityType, matchRateOf, median, perThousand, trackingGap, type Confidence, type LeadType, type Threshold } from "@/lib/marketing/rules";
import { accountSplitByAd, addOutcome, emptyOutcome, emptySplit, metricsOf, monthWindow, monthWindows, splitSpend, sumCounts, sumSplits, unknownTypeSpend, type AdForSplit, type AdOutcome, type Counts, type MonthWindow, type Side, type SideMetrics, type SplitTotals } from "@/lib/marketing/split";
import { accountIdForSuffix, emptyPlacementCounts, placeContact, type Placement, type PlacementRule } from "@/lib/marketing/placement";
import { emptyRow, type AdTableRow } from "@/lib/marketing/tableRows";
import { readTargets, type Targets } from "@/lib/marketing/targets";

export type { ViewLevel };

// ---- the Meta hierarchy --------------------------------------------------------------------------

export interface AdInfo {
  id: string;
  accountId: string;
  adsetId: string | null;
  campaignId: string | null;
  name: string | null;
  /** The name with "(…1234)" appended when other ads share it. */
  displayName: string;
  adsetName: string | null;
  campaignName: string | null;
  effectiveStatus: string | null;
  createdTime: string | null;
  createdDay: string | null;
  thumbnail: string | null;
}

interface BudgetHolder {
  dailyBudget: number | null;
  lifetimeBudget: number | null;
  effectiveStatus: string | null;
  createdTime: string | null;
  name: string | null;
  accountId: string;
  campaignId: string | null;
}

export interface Hierarchy {
  ads: Map<string, AdInfo>;
  adsets: Map<string, BudgetHolder>;
  campaigns: Map<string, BudgetHolder>;
  index: AdIndex;
}

type AdRow = { id: string; account_id: string; campaign_id: string | null; adset_id: string | null; name: string | null; effective_status: string | null; created_time: string | null; thumbnail_url: string | null };
type AdsetRow = { id: string; account_id: string; campaign_id: string | null; name: string | null; effective_status: string | null; created_time: string | null; daily_budget: number | null; lifetime_budget: number | null };
type CampaignRow = { id: string; account_id: string; name: string | null; effective_status: string | null; created_time: string | null; daily_budget: number | null; lifetime_budget: number | null };

const dayOf = (iso: string | null): string | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? nyDayKey(new Date(t)) : null;
};

export function hierarchy(): Hierarchy {
  const db = getDb();
  const adsets = new Map<string, BudgetHolder>();
  for (const r of db.prepare(`SELECT id, account_id, campaign_id, name, effective_status, created_time, daily_budget, lifetime_budget FROM meta_adsets`).all() as unknown as AdsetRow[]) adsets.set(r.id, { dailyBudget: r.daily_budget, lifetimeBudget: r.lifetime_budget, effectiveStatus: r.effective_status, createdTime: r.created_time, name: r.name, accountId: r.account_id, campaignId: r.campaign_id });
  const campaigns = new Map<string, BudgetHolder>();
  for (const r of db.prepare(`SELECT id, account_id, name, effective_status, created_time, daily_budget, lifetime_budget FROM meta_campaigns`).all() as unknown as CampaignRow[]) campaigns.set(r.id, { dailyBudget: r.daily_budget, lifetimeBudget: r.lifetime_budget, effectiveStatus: r.effective_status, createdTime: r.created_time, name: r.name, accountId: r.account_id, campaignId: null });
  const rows = db.prepare(`SELECT id, account_id, campaign_id, adset_id, name, effective_status, created_time, thumbnail_url FROM meta_ads`).all() as unknown as AdRow[];
  const names = disambiguateNames(rows.map((r) => ({ id: r.id, name: r.name })));
  const ads = new Map<string, AdInfo>();
  for (const r of rows) {
    const as = r.adset_id ? adsets.get(r.adset_id) : undefined;
    const campaignId = r.campaign_id ?? as?.campaignId ?? null;
    const cp = campaignId ? campaigns.get(campaignId) : undefined;
    ads.set(r.id, { id: r.id, accountId: r.account_id, adsetId: r.adset_id, campaignId, name: r.name, displayName: names.get(r.id) ?? r.id, adsetName: as?.name ?? null, campaignName: cp?.name ?? null, effectiveStatus: r.effective_status, createdTime: r.created_time, createdDay: dayOf(r.created_time), thumbnail: r.thumbnail_url });
  }
  const index: AdIndex = {
    ads: new Map([...ads.values()].map((a) => [a.id, { adsetId: a.adsetId, campaignId: a.campaignId, accountId: a.accountId }])),
    adsets: new Map([...adsets].map(([id, a]) => [id, { campaignId: a.campaignId, accountId: a.accountId }])),
    campaigns: new Map([...campaigns].map(([id, c]) => [id, { accountId: c.accountId }])),
  };
  return { ads, adsets, campaigns, index };
}

/** "$50 / day" or "$1,200 lifetime" for the level that holds the budget; null when it holds none. */
function budgetText(h: BudgetHolder | undefined): string | null {
  if (!h) return null;
  if (h.dailyBudget !== null) return `${usd0(h.dailyBudget)} / day`;
  if (h.lifetimeBudget !== null) return `${usd0(h.lifetimeBudget)} lifetime`;
  return null;
}

const usd0 = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

// ---- outcomes per ad for a window -----------------------------------------------------------------

type ContactRow = { id: string; name: string | null; tags: string | null; source: string | null; date_added: string; assigned_to: string | null; meta_ad_id: string | null; meta_adset_id: string | null; meta_campaign_id: string | null };
const CONTACT_COLS = "id, name, tags, source, date_added, assigned_to, meta_ad_id, meta_adset_id, meta_campaign_id";

function contactsById(ids: (string | null)[]): Map<string, ContactRow> {
  const out = new Map<string, ContactRow>();
  const uniq = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  const db = getDb();
  for (let i = 0; i < uniq.length; i += 500) {
    const chunk = uniq.slice(i, i + 500);
    for (const r of db.prepare(`SELECT ${CONTACT_COLS} FROM contacts WHERE id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as unknown as ContactRow[]) out.set(r.id, r);
  }
  return out;
}

/** The chosen live opportunity per contact (program pipelines preferred, then the latest updated): its status and owner. The Leads band's rule for Lost. */
function chosenOpps(contactIds: string[]): Map<string, { status: string; owner: string | null; pipelineId: string }> {
  const army = mappingConfig.programs.army.pipelineId;
  const vet = mappingConfig.programs.veteran.pipelineId;
  const db = getDb();
  const chosen = new Map<string, { program: boolean; updated: string; status: string; owner: string | null; pipelineId: string }>();
  for (let i = 0; i < contactIds.length; i += 500) {
    const chunk = contactIds.slice(i, i + 500);
    const rows = db.prepare(`SELECT contact_id, pipeline_id, status, assigned_to, COALESCE(updated_at, '') AS updated_at FROM opportunities WHERE missing_since IS NULL AND contact_id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as unknown as { contact_id: string; pipeline_id: string; status: string; assigned_to: string | null; updated_at: string }[];
    for (const r of rows) {
      const program = r.pipeline_id === army || r.pipeline_id === vet;
      const cur = chosen.get(r.contact_id);
      if (!cur || (program && !cur.program) || (program === cur.program && r.updated_at > cur.updated)) chosen.set(r.contact_id, { program, updated: r.updated_at, status: r.status, owner: r.assigned_to, pipelineId: r.pipeline_id });
    }
  }
  return new Map([...chosen].map(([id, c]) => [id, { status: c.status, owner: c.owner, pipelineId: c.pipelineId }]));
}

/** Appointments (not deleted) per contact: how many, and how many held (status showed). */
function appointmentsFor(contactIds: string[]): Map<string, { booked: number; held: number }> {
  const out = new Map<string, { booked: number; held: number }>();
  const db = getDb();
  for (let i = 0; i < contactIds.length; i += 500) {
    const chunk = contactIds.slice(i, i + 500);
    const rows = db.prepare(`SELECT contact_id, status FROM appointments WHERE deleted = 0 AND contact_id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as unknown as { contact_id: string; status: string | null }[];
    for (const r of rows) {
      const cur = out.get(r.contact_id) ?? { booked: 0, held: 0 };
      cur.booked += 1;
      if ((r.status ?? "").toLowerCase() === "showed") cur.held += 1;
      out.set(r.contact_id, cur);
    }
  }
  return out;
}

export interface Coverage {
  leads: number;
  army: number;
  veteran: number;
  unknown: number;
  /** Leads whose tags carry both markers (counted as unknown only when no pipeline decided). */
  taggedBoth: number;
  byPipeline: number;
  byTags: number;
  untyped: number;
}

export interface OutcomeSet {
  start: Date;
  end: Date;
  /** Per Meta ad id: spend for the window and the outcomes of the contacts carrying that AD ID. Ads with spend and no contact are included (zero counts). */
  ads: Map<string, AdOutcome>;
  /** Per ad account id: contacts known only to an ad set or a campaign of the account (no AD ID): counts only, no spend. */
  coarse: Map<string, AdOutcome>;
  /** Per ad account id (decision #111): contacts with no usable Meta id placed on the account by their source, form name or tag: counts only, no spend. */
  placed: Map<string, AdOutcome>;
  /** Contacts with no usable Meta id that no placement rule could place ("Unplaced"): counts only. Outside every card. */
  outside: AdOutcome;
  /** Contacts whose ids point at an ad / ad set / campaign Meta never sent (they are then placed like id-less contacts). */
  unknownIds: number;
  /** The placement rule per contact that needed one (no usable Meta id), with the account it landed on (null = Unplaced). */
  placements: Map<string, Placement & { accountId: string | null }>;
  /** How many of the window's leads each placement rule placed ("none" = Unplaced); leads with a usable Meta id are not counted here. */
  placementCounts: Record<PlacementRule, number>;
  coverage: Coverage;
  /** Meta's own figures per ad for the window (spend, leads, impressions, clicks, frequency weight). */
  meta: Map<string, ObjTotals>;
  /** Everything needed to build other views of the same contacts. */
  leads: ContactRow[];
  contacts: Map<string, ContactRow>;
  attribution: Map<string, Attribution>;
  types: Map<string, TypeResult>;
  ledger: LedgerEntry[];
  wons: WonLine[];
  lost: Set<string>;
  owners: Map<string, string | null>;
  appts: Map<string, { booked: number; held: number }>;
  /** Per ad id: the Facebook pages named in its contacts' GHL sources, with counts. */
  pages: Map<string, Map<string, number>>;
}

/** Everything per ad for [start, end): spend (Meta's day keys for the window), leads created, appointments, submissions, wons and lost by lead type. */
export function adOutcomes(start: Date, end: Date, h: Hierarchy, cfg: MarketingConfig, biz: BusinessConfig): OutcomeSet {
  const { since, until } = dayKeysOf({ start, end });
  const meta = metaByObject("ad", since, until);
  const ads = new Map<string, AdOutcome>();
  const coarse = new Map<string, AdOutcome>();
  const placed = new Map<string, AdOutcome>();
  const outside = emptyOutcome();
  const accountIds = metaAccountsList().map((a) => a.id);
  const placements = new Map<string, Placement & { accountId: string | null }>();
  const placementCounts = emptyPlacementCounts();
  const place = (c: ContactRow): Placement & { accountId: string | null } => {
    let p = placements.get(c.id);
    if (!p) {
      const raw = placeContact({ source: c.source, tags: parseTags(c.tags) }, cfg.placement);
      const accountId = accountIdForSuffix(raw.suffix, accountIds);
      // A rule that points at an account Meta does not list cannot place the lead: it is Unplaced.
      p = accountId ? { ...raw, accountId } : { rule: "none", suffix: raw.suffix, matched: raw.matched, accountId: null };
      placements.set(c.id, p);
    }
    return p;
  };
  const get = (m: Map<string, AdOutcome>, k: string) => {
    let o = m.get(k);
    if (!o) {
      o = emptyOutcome();
      m.set(k, o);
    }
    return o;
  };
  for (const [id, t] of meta) if (t.spend > 0) get(ads, id).spend = t.spend;

  const leads = getDb().prepare(`SELECT ${CONTACT_COLS} FROM contacts WHERE date_added >= ? AND date_added < ?`).all(start.toISOString(), end.toISOString()) as unknown as ContactRow[];
  const ledger = submissionLedger(start, end);
  const wons = wonEventsBetween(start, end);
  const contacts = contactsById([...ledger.map((l) => l.contactId), ...wons.map((w) => w.contactId)]);
  for (const c of leads) contacts.set(c.id, c);
  const leadIds = leads.map((c) => c.id);
  const chosen = chosenOpps(leadIds);
  const lost = new Set<string>();
  const owners = new Map<string, string | null>();
  for (const c of leads) {
    const o = chosen.get(c.id);
    if (o?.status === "lost") lost.add(c.id);
    owners.set(c.id, o?.owner ?? c.assigned_to ?? null);
  }
  const appts = appointmentsFor(leadIds);
  const types = contactTypes(contacts.values(), biz, programPipelines());

  const attribution = new Map<string, Attribution>();
  const join = (c: ContactRow): Attribution => {
    let a = attribution.get(c.id);
    if (!a) {
      const tags = parseTags(c.tags);
      a = joinContact({ adId: c.meta_ad_id, adsetId: c.meta_adset_id, campaignId: c.meta_campaign_id, groupKey: groupForContact(tags.map((t) => t.toLowerCase()), c.source, cfg)?.key ?? NO_GROUP }, h.index);
      attribution.set(c.id, a);
    }
    return a;
  };
  let unknownIds = 0;
  const target = (c: ContactRow | undefined): AdOutcome => {
    if (!c) return outside;
    const a = join(c);
    if (a.level === "ad" && a.known && a.adId) return get(ads, a.adId);
    if ((a.level === "adset" || a.level === "campaign" || a.level === "ad") && a.accountId) return get(coarse, a.accountId);
    if (a.level !== "group" && a.level !== "none") unknownIds += 1;
    const p = place(c);
    return p.accountId ? get(placed, p.accountId) : outside;
  };
  const typeOf = (c: ContactRow | undefined): LeadType => (c ? (types.get(c.id)?.type ?? "unknown") : "unknown");
  const bump = (counts: Counts, t: LeadType, by = 1) => {
    counts[t] += by;
  };
  const coverage: Coverage = { leads: leads.length, army: 0, veteran: 0, unknown: 0, taggedBoth: 0, byPipeline: 0, byTags: 0, untyped: 0 };
  const pages = new Map<string, Map<string, number>>();
  for (const c of leads) {
    const tr = types.get(c.id) ?? { type: "unknown" as const, from: "none" as const, taggedBoth: false };
    coverage[tr.type] += 1;
    if (tr.taggedBoth) coverage.taggedBoth += 1;
    if (tr.from === "pipeline") coverage.byPipeline += 1;
    else if (tr.from === "tags") coverage.byTags += 1;
    else coverage.untyped += 1;
    const o = target(c);
    const pl = placements.get(c.id);
    if (pl) placementCounts[pl.rule] += 1;
    bump(o.leads, tr.type);
    if (lost.has(c.id)) bump(o.lost, tr.type);
    const ap = appts.get(c.id);
    if (ap) {
      bump(o.appointments, tr.type, ap.booked);
      bump(o.held, tr.type, ap.held);
    }
    const a = attribution.get(c.id);
    const p = pageFromSource(c.source);
    if (p && a?.level === "ad" && a.adId) {
      const m = pages.get(a.adId) ?? new Map<string, number>();
      m.set(p, (m.get(p) ?? 0) + 1);
      pages.set(a.adId, m);
    }
  }
  for (const l of ledger) {
    const c = l.contactId ? contacts.get(l.contactId) : undefined;
    bump(target(c).submissions, typeOf(c));
  }
  for (const w of wons) {
    const c = w.contactId ? contacts.get(w.contactId) : undefined;
    bump(target(c).won, typeOf(c));
  }
  return { start, end, ads, coarse, placed, outside, unknownIds, placements, placementCounts, coverage, meta, leads, contacts, attribution, types, ledger, wons, lost, owners, appts, pages };
}

// ---- accounts ----------------------------------------------------------------------------------------

export interface AccountRef {
  id: string;
  masked: string;
  label: string;
}

/** Ad accounts in config order (config/marketing.json), then any other account Meta lists. */
export function orderedAccounts(cfg: MarketingConfig): AccountRef[] {
  const list = metaAccountsList().map((a) => ({ id: a.id, masked: maskAccountId(a.id), label: accountDisplay(a.id, a.name, cfg) }));
  const rank = (id: string) => {
    const i = cfg.accounts.findIndex((a) => a === accountConfig(id, cfg));
    return i < 0 ? 999 : i;
  };
  return list.sort((a, b) => rank(a.id) - rank(b.id) || a.label.localeCompare(b.label));
}

// ---- the trailing window -----------------------------------------------------------------------------

const trailingMemo = new WeakMap<Hierarchy, Map<string, OutcomeSet>>();

/** The outcome set for the trailing window (config trailingDays) ending now: the headline cost per won, the confidence badge and the provisional thresholds all read it (decision #116). Computed once per hierarchy and instant. */
export function trailingOutcomes(now: Date, h: Hierarchy, cfg: MarketingConfig, biz: BusinessConfig): OutcomeSet {
  const start = new Date(now.getTime() - biz.thresholds.trailingDays * 86_400_000);
  const key = `${start.toISOString()}|${now.toISOString()}`;
  let m = trailingMemo.get(h);
  if (!m) {
    m = new Map();
    trailingMemo.set(h, m);
  }
  let o = m.get(key);
  if (!o) {
    o = adOutcomes(start, now, h, cfg, biz);
    m.set(key, o);
  }
  return o;
}

export const trailingWindowText = (now: Date, biz: BusinessConfig): string => fmtRangeShort(new Date(now.getTime() - biz.thresholds.trailingDays * 86_400_000), now, true);

/** Median days from the lead's creation to its won, by lead type (decision #116); null without a won of that type. */
export interface DaysToWon {
  army: number | null;
  veteran: number | null;
  all: number | null;
  sample: { army: number; veteran: number; all: number };
}

function daysToWonOf(wons: WonLine[], contacts: Map<string, ContactRow>, types: Map<string, TypeResult>): DaysToWon {
  const by = { army: [] as number[], veteran: [] as number[], all: [] as number[] };
  for (const w of wons) {
    const c = w.contactId ? contacts.get(w.contactId) : undefined;
    if (!c) continue;
    const created = Date.parse(c.date_added);
    const won = Date.parse(w.wonAt);
    if (!Number.isFinite(created) || !Number.isFinite(won)) continue;
    const d = Math.max(0, (won - created) / 86_400_000);
    by.all.push(d);
    const t = types.get(c.id)?.type;
    if (t === "army" || t === "veteran") by[t].push(d);
  }
  const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
  return { army: r1(median(by.army)), veteran: r1(median(by.veteran)), all: r1(median(by.all)), sample: { army: by.army.length, veteran: by.veteran.length, all: by.all.length } };
}

// ---- targets and thresholds ------------------------------------------------------------------------

export interface ThresholdSet {
  targets: Targets;
  /** One cost-per-submission threshold for every ad account. */
  cps: Threshold;
  /** One cost-per-won threshold per lead type (decision #116), a provisional one capped at the revenue per won minus the rep commission. */
  cpwVeteran: Threshold;
  cpwArmy: Threshold;
  caps: Record<Side, number>;
  /** The trailing per-ad medians (before the factor and the cap) and how many ads they rest on, for the Settings page. */
  medians: { cps: number | null; cpwVeteran: number | null; cpwArmy: number | null };
  samples: { cps: number; cpwVeteran: number; cpwArmy: number };
  /** The trailing window the provisional medians come from. */
  windowText: string;
  factor: number;
  trailingDays: number;
}

const medianOf = (v: number[]): number | null => median(v);

/** The thresholds in force (decision #116: one set for every account, per lead type): the admin's targets when set, else the provisional trailing median × factor over every account's ads, capped for cost per won at the revenue per won minus the rep commission; else none. */
export function thresholdSet(now: Date, h: Hierarchy = hierarchy(), cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig(), targets: Targets = readTargets()): ThresholdSet {
  const t = biz.thresholds;
  const o = trailingOutcomes(now, h, cfg, biz);
  const cps: number[] = [];
  const cpwV: number[] = [];
  const cpwA: number[] = [];
  for (const [adId, ad] of o.ads) {
    if (!h.ads.has(adId) || !(ad.spend > 0)) continue;
    const subs = sumCounts(ad.submissions);
    if (subs > 0) cps.push(ad.spend / subs);
    // Per ad, the spend goes to the ad's own lead types (the by-ad rule), so a type's cost per won is its share of the spend over its wons.
    const sp = splitSpend(ad.spend, ad.leads);
    if (ad.won.veteran > 0 && sp.veteran > 0) cpwV.push(sp.veteran / ad.won.veteran);
    if (ad.won.army > 0 && sp.army > 0) cpwA.push(sp.army / ad.won.army);
  }
  const caps: Record<Side, number> = { veteran: Math.max(0, biz.enrollmentValue.veteran - biz.economics.repCommissionPerWon), army: Math.max(0, biz.enrollmentValue.army - biz.economics.repCommissionPerWon) };
  return {
    targets,
    cps: effectiveThreshold(targets.cps, cps, t.provisionalFactor),
    cpwVeteran: capThreshold(effectiveThreshold(targets.cpwVeteran, cpwV, t.provisionalFactor), caps.veteran),
    cpwArmy: capThreshold(effectiveThreshold(targets.cpwArmy, cpwA, t.provisionalFactor), caps.army),
    caps,
    medians: { cps: medianOf(cps), cpwVeteran: medianOf(cpwV), cpwArmy: medianOf(cpwA) },
    samples: { cps: cps.length, cpwVeteran: cpwV.length, cpwArmy: cpwA.length },
    windowText: trailingWindowText(now, biz),
    factor: t.provisionalFactor,
    trailingDays: t.trailingDays,
  };
}

export const thresholdText = (th: Threshold): string => {
  if (th.value === null) return "no threshold";
  if (th.source === "target") return `${usd0(th.value)} target`;
  const ads = `${th.sample} ad${th.sample === 1 ? "" : "s"}`;
  return th.capped ? `${usd0(th.value)} provisional, capped (median × factor would be ${usd0(th.uncapped ?? th.value)}, ${ads})` : `${usd0(th.value)} provisional (median × factor, ${ads})`;
};

// ---- the unified ad rows ------------------------------------------------------------------------------

export interface AdTableData {
  /** Every Meta ad with spend or a contact in the range (ad level, known ads only), submissions first. */
  rows: AdTableRow[];
  /** Only ads Meta reports ACTIVE, cheapest submission first. */
  active: AdTableRow[];
  /** Ads with at least one won in the range, most wons first. */
  enrollments: AdTableRow[];
  /** The By ad views: the ad view = `rows` plus the fallback rows (ad set only, campaign only, tag/source); ad set and campaign views roll the same contacts up. */
  views: Record<ViewLevel, AdTableRow[]>;
  thresholds: ThresholdSet;
  attributionNote: string;
  smallTestSpend: number;
  trackingGapBelow: number;
  confidenceRule: { minSubmissions: number; minWon: number };
  /** The trailing window behind the headline cost per won and the confidence badge (decision #116). */
  trailingText: string;
  trailingDays: number;
  coverage: { contacts: number; withAdId: number; adsetOnly: number; campaignOnly: number; none: number };
  totals: { leads: number; submissions: number; won: number; spend: Record<ViewLevel, number> };
  /** Wons in the range whose contact has no lead type (so no revenue): to be fixed in GHL. */
  unknownWons: UnknownWon[];
  /** Counts the Enrollments table reports beside its rows. */
  wonElsewhere: { coarse: number; placed: number; unplaced: number; total: number };
  outcomes: OutcomeSet;
}

export interface UnknownWon {
  contactId: string;
  name: string | null;
  wonAt: string;
  pipeline: string;
  tags: string[];
  adName: string | null;
  owner: string | null;
}

function pageOf(o: OutcomeSet, adId: string, accountLabel: string | null): { page: string | null; pageFrom: AdTableRow["pageFrom"] } {
  const m = o.pages.get(adId);
  if (m && m.size) return { page: [...m].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0], pageFrom: "source" };
  return accountLabel ? { page: accountLabel, pageFrom: "account" } : { page: null, pageFrom: null };
}

const sumC = (c: Counts) => c.army + c.veteran + c.unknown;

/** One ad's row from the outcome set (no best / flag yet: those need the thresholds). `trailing` is the trailing window's outcome set (decision #116: headline cost per won, confidence). */
function adRow(id: string, ad: AdInfo | undefined, out: AdOutcome, o: OutcomeSet, accounts: Map<string, AccountRef>, biz: BusinessConfig, now: Date, cfg: MarketingConfig, h: Hierarchy, trailing: OutcomeSet): AdTableRow {
  const r = emptyRow(`ad:${id}`, "ad", ad ? ad.displayName : `Ad …${id.slice(-6)} (not in the Meta cache)`);
  const acc = ad ? accounts.get(ad.accountId) : undefined;
  const accountLabel = ad ? (acc?.label ?? accountDisplay(ad.accountId, null, cfg)) : null;
  const t = o.meta.get(id);
  const leads = sumC(out.leads);
  const subs = sumC(out.submissions);
  const won = sumC(out.won);
  const revenue = out.won.army * biz.enrollmentValue.army + out.won.veteran * biz.enrollmentValue.veteran;
  const p = pageOf(o, id, accountLabel);
  const created = ad?.createdTime ? Date.parse(ad.createdTime) : NaN;
  r.known = Boolean(ad);
  r.id = id;
  r.adsetName = ad?.adsetName ?? null;
  r.campaignName = ad?.campaignName ?? null;
  r.page = p.page;
  r.pageFrom = p.pageFrom;
  r.accountLabel = accountLabel;
  r.accountMasked = ad ? (acc?.masked ?? maskAccountId(ad.accountId)) : null;
  r.status = ad?.effectiveStatus ?? null;
  r.startDay = ad?.createdDay ?? null;
  r.daysRunning = ageDays(Number.isFinite(created) ? created : null, now.getTime());
  // The budget belongs to the ad set, or to the campaign when it holds the budget (CBO); the ad row shows its owner's (decision #116).
  const asBudget = budgetText(ad?.adsetId ? h.adsets.get(ad.adsetId) : undefined);
  const cpBudget = budgetText(ad?.campaignId ? h.campaigns.get(ad.campaignId) : undefined);
  r.budget = asBudget ?? cpBudget;
  r.budgetOwner = asBudget ? "adset" : cpBudget ? "campaign" : null;
  r.spend = ad ? out.spend : null;
  r.metaLeads = ad ? (t?.leads ?? 0) : null;
  r.leads = leads;
  r.army = out.leads.army;
  r.veteran = out.leads.veteran;
  r.unknown = out.leads.unknown;
  r.appointments = sumC(out.appointments);
  r.held = sumC(out.held);
  r.submissions = subs;
  r.won = won;
  r.wonArmy = out.won.army;
  r.wonVeteran = out.won.veteran;
  r.wonUnknown = out.won.unknown;
  r.lost = sumC(out.lost);
  r.cps = out.spend > 0 && subs > 0 ? out.spend / subs : null;
  r.cpw = out.spend > 0 && won > 0 ? out.spend / won : null;
  r.revenue = ad ? revenue : null;
  r.roas = ad && out.spend > 0 ? revenue / out.spend : null;
  // Trailing window: the headline cost per won and the confidence badge read it, not the range (decision #116).
  const tr = trailing.ads.get(id);
  const trWon = tr ? sumC(tr.won) : 0;
  const trSubs = tr ? sumC(tr.submissions) : 0;
  r.trailingSpend = ad ? (tr?.spend ?? 0) : null;
  r.trailingSubmissions = trSubs;
  r.trailingWon = trWon;
  r.trailingWonArmy = tr?.won.army ?? 0;
  r.trailingWonVeteran = tr?.won.veteran ?? 0;
  r.cpwTrailing = tr && tr.spend > 0 && trWon > 0 ? tr.spend / trWon : null;
  r.majorityType = majorityType(tr && sumC(tr.leads) > 0 ? tr.leads : out.leads);
  r.confidence = confidenceOf(trSubs, trWon, biz.thresholds.confidence);
  r.ngtEarnings = ad && biz.funder.earnsPerWon.veteran !== null ? out.won.veteran * biz.funder.earnsPerWon.veteran : null;
  r.thumbnail = ad?.thumbnail ?? null;
  r.note = ad ? null : "This ad id is on the contact but Meta has not sent the ad (another ad account, or deleted): no name or spend.";
  r.matchRate = ad ? matchRateOf(leads, r.metaLeads) : null;
  r.trackingGap = trackingGap(r.matchRate, biz.thresholds.trackingGapBelow);
  return r;
}

/** Flagged / vs-target against the thresholds in force (mutates the rows): cost per submission against the one cps threshold; the trailing cost per won against the cost-per-won threshold for the row's majority lead type (decision #116). */
function judge(rows: AdTableRow[], th: ThresholdSet, biz: BusinessConfig): void {
  const cps = th.cps.value;
  for (const r of rows) {
    if (!r.id) continue;
    r.vsTarget = cps !== null && r.cps !== null ? (r.cps <= cps ? "under" : "over") : null;
    const cpwTh = r.majorityType === "army" ? th.cpwArmy : r.majorityType === "veteran" ? th.cpwVeteran : null;
    r.cpwTarget = cpwTh?.value ?? null;
    r.vsCpwTarget = r.cpwTarget !== null && r.cpwTrailing !== null && r.cpwTrailing !== undefined ? (r.cpwTrailing <= r.cpwTarget ? "under" : "over") : null;
    const flagged = !r.trackingGap && r.submissions === 0 && cps !== null && (r.spend ?? 0) > biz.thresholds.flagSpendMultiple * cps;
    r.flagged = flagged;
    r.flagReason = flagged ? `No submission on ${usd0(r.spend ?? 0)} of spend, more than ${biz.thresholds.flagSpendMultiple}× the ${th.cps.source === "target" ? "target" : "provisional"} cost per submission of ${usd0(cps as number)}.` : null;
  }
}

function sortBySubs(a: AdTableRow, b: AdTableRow): number {
  return b.submissions - a.submissions || (b.spend ?? -1) - (a.spend ?? -1) || b.leads - a.leads || a.name.localeCompare(b.name);
}

/** The fallback and roll-up rows of one By ad view, from the same contacts. */
function viewRows(o: OutcomeSet, h: Hierarchy, view: ViewLevel, adRows: Map<string, AdTableRow>, accounts: Map<string, AccountRef>, biz: BusinessConfig, cfg: MarketingConfig, now: Date, trailing: OutcomeSet): AdTableRow[] {
  const { since, until } = dayKeysOf(o);
  const groupLabels = new Map<string, string>([...cfg.campaigns.map((g) => [g.key, g.label] as [string, string]), [NO_GROUP, NO_GROUP_LABEL]]);
  const spendAt = view === "ad" ? null : metaByObject(view, since, until);
  const rows = new Map<string, AdTableRow>();
  const pagesOf = new Map<string, Map<string, number>>();
  const shortId = (id: string) => `…${id.slice(-6)}`;
  const rowFor = (a: Attribution): AdTableRow => {
    const key = rowKeyFor(a, view);
    let r = rows.get(key);
    if (r) return r;
    const [kind, id] = key.split(":", 2) as [string, string];
    if (view === "ad" && kind === "ad") {
      // Ad rows come from the unified set; an ad the set does not know (an id Meta never sent) gets an unknown row.
      r = adRows.get(id) ?? adRow(id, undefined, emptyOutcome(), o, accounts, biz, now, cfg, h, trailing);
      rows.set(key, r);
      return r;
    }
    if (kind === "group") {
      r = emptyRow(key, "group", `${groupLabels.get(id) ?? id} · no Meta ids on the contact`);
      r.note = "The contact carries no AD ID, Adset ID or Campaign ID; attributed by its tag or source only, so no ad-level spend.";
    } else if (kind === "adset") {
      const as = h.adsets.get(id);
      const cp = as?.campaignId ? h.campaigns.get(as.campaignId) : a.campaignId ? h.campaigns.get(a.campaignId) : undefined;
      const own = view === "adset";
      const t = own ? spendAt?.get(id) : undefined;
      r = emptyRow(key, "adset", as ? `${as.name ?? id}${own ? "" : " · ad set only"}` : `Ad set ${shortId(id)} (not in the Meta cache)`);
      r.known = Boolean(as);
      r.id = id;
      r.adsetName = as?.name ?? shortId(id);
      r.campaignName = cp?.name ?? (a.campaignId ? shortId(a.campaignId) : null);
      r.status = own ? (as?.effectiveStatus ?? null) : null;
      r.startDay = own ? dayOf(as?.createdTime ?? null) : null;
      r.budget = own ? budgetText(as) : null;
      r.budgetOwner = own && r.budget ? "adset" : null;
      r.spend = own && as ? (t?.spend ?? 0) : null;
      r.metaLeads = own && as ? (t?.leads ?? 0) : null;
      r.note = !as ? "This ad set id is on the contact but Meta has not sent the ad set: no name or spend." : own ? null : "Contacts with an Adset ID but no AD ID: their spend sits under the ad set's ads above.";
      if (as) {
        const acc = accounts.get(as.accountId);
        r.accountLabel = acc?.label ?? accountDisplay(as.accountId, null, cfg);
        r.accountMasked = acc?.masked ?? maskAccountId(as.accountId);
      }
    } else {
      const cp = h.campaigns.get(id);
      const own = view === "campaign";
      const t = own ? spendAt?.get(id) : undefined;
      r = emptyRow(key, "campaign", cp ? `${cp.name ?? id}${own ? "" : " · campaign only"}` : `Campaign ${shortId(id)} (not in the Meta cache)`);
      r.known = Boolean(cp);
      r.id = id;
      r.campaignName = cp?.name ?? shortId(id);
      r.status = own ? (cp?.effectiveStatus ?? null) : null;
      r.startDay = own ? dayOf(cp?.createdTime ?? null) : null;
      r.budget = own ? budgetText(cp) : null;
      r.budgetOwner = own && r.budget ? "campaign" : null;
      r.spend = own && cp ? (t?.spend ?? 0) : null;
      r.metaLeads = own && cp ? (t?.leads ?? 0) : null;
      r.note = !cp ? "This campaign id is on the contact but Meta has not sent the campaign: no name or spend." : own ? null : "Contacts with a Campaign ID but no AD ID or Adset ID: their spend sits under the campaign's ad sets and ads above.";
      if (cp) {
        const acc = accounts.get(cp.accountId);
        r.accountLabel = acc?.label ?? accountDisplay(cp.accountId, null, cfg);
        r.accountMasked = acc?.masked ?? maskAccountId(cp.accountId);
      }
    }
    rows.set(key, r);
    return r;
  };
  const typeOf = (id: string | null | undefined): LeadType => (id ? (o.types.get(id)?.type ?? "unknown") : "unknown");
  const none: Attribution = { level: "none", adId: null, adsetId: null, campaignId: null, accountId: null, known: false, groupKey: NO_GROUP };
  const attr = (id: string | null | undefined): Attribution => (id ? (o.attribution.get(id) ?? none) : none);
  const unified = (a: Attribution) => view === "ad" && a.level === "ad" && a.known;
  for (const c of o.leads) {
    const a = attr(c.id);
    const r = rowFor(a);
    if (unified(a)) continue; // the unified row already holds this contact
    const t = typeOf(c.id);
    r.leads += 1;
    r[t] += 1;
    if (o.lost.has(c.id)) r.lost += 1;
    const ap = o.appts.get(c.id);
    if (ap) {
      r.appointments += ap.booked;
      r.held += ap.held;
    }
    const p = pageFromSource(c.source);
    if (p) {
      const m = pagesOf.get(r.key) ?? new Map<string, number>();
      m.set(p, (m.get(p) ?? 0) + 1);
      pagesOf.set(r.key, m);
    }
  }
  for (const l of o.ledger) {
    const a = attr(l.contactId);
    const r = rowFor(a);
    if (!unified(a)) r.submissions += 1;
  }
  for (const w of o.wons) {
    const a = attr(w.contactId);
    const r = rowFor(a);
    if (unified(a)) continue;
    const t = typeOf(w.contactId);
    r.won += 1;
    if (t === "army") r.wonArmy += 1;
    else if (t === "veteran") r.wonVeteran += 1;
    else r.wonUnknown += 1;
  }
  // Meta objects with spend in the range and no contact at all still show (spend, 0 leads).
  if (view === "ad") {
    for (const [id, r] of adRows) if (!rows.has(`ad:${id}`)) rows.set(`ad:${id}`, r);
  } else {
    for (const [id, t] of spendAt ?? []) {
      if (t.spend <= 0 || rows.has(`${view}:${id}`)) continue;
      rowFor({ level: view, adId: null, adsetId: view === "adset" ? id : null, campaignId: view === "campaign" ? id : (h.adsets.get(id)?.campaignId ?? null), accountId: t.accountId, known: true, groupKey: NO_GROUP });
    }
  }
  // The trailing window rolled up to this view's level (decision #116), for the own ad set / campaign rows' headline cost per won and confidence.
  const trailingAt = new Map<string, AdOutcome>();
  if (view !== "ad") {
    for (const [adId, out] of trailing.ads) {
      const info = h.ads.get(adId);
      const k = view === "adset" ? info?.adsetId : info?.campaignId;
      if (!k) continue;
      const acc = trailingAt.get(k) ?? emptyOutcome();
      addOutcome(acc, out);
      trailingAt.set(k, acc);
    }
  }
  const perWon = biz.funder.earnsPerWon.veteran;
  const list = [...rows.values()];
  for (const r of list) {
    if (view === "ad" && r.level === "ad") continue;
    if (r.spend !== null && r.id) {
      const tr = trailingAt.get(r.id);
      const trWon = tr ? sumC(tr.won) : 0;
      const trSubs = tr ? sumC(tr.submissions) : 0;
      r.trailingSpend = tr?.spend ?? 0;
      r.trailingSubmissions = trSubs;
      r.trailingWon = trWon;
      r.trailingWonArmy = tr?.won.army ?? 0;
      r.trailingWonVeteran = tr?.won.veteran ?? 0;
      r.cpwTrailing = tr && tr.spend > 0 && trWon > 0 ? tr.spend / trWon : null;
      r.majorityType = majorityType(tr && sumC(tr.leads) > 0 ? tr.leads : r);
    }
    r.ngtEarnings = r.spend !== null && perWon !== null ? r.wonVeteran * perWon : null;
    const pm = pagesOf.get(r.key);
    if (pm && pm.size) {
      r.page = [...pm].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0];
      r.pageFrom = "source";
    } else if (r.level !== "group" && r.accountLabel) {
      r.page = r.accountLabel;
      r.pageFrom = "account";
    }
    if (r.spend !== null) {
      r.cps = r.spend > 0 && r.submissions > 0 ? r.spend / r.submissions : null;
      r.cpw = r.spend > 0 && r.won > 0 ? r.spend / r.won : null;
      r.revenue = r.wonArmy * biz.enrollmentValue.army + r.wonVeteran * biz.enrollmentValue.veteran;
      r.roas = r.spend > 0 ? r.revenue / r.spend : null;
    }
    r.matchRate = r.spend !== null ? matchRateOf(r.leads, r.metaLeads) : null;
    r.trackingGap = trackingGap(r.matchRate, biz.thresholds.trackingGapBelow);
    r.confidence = r.spend !== null && r.id && r.trailingSubmissions !== undefined ? confidenceOf(r.trailingSubmissions, r.trailingWon ?? 0, biz.thresholds.confidence) : confidenceOf(r.submissions, r.won, biz.thresholds.confidence);
  }
  list.sort(sortBySubs);
  return list;
}

/** Every per-ad table for the range, from one computation. */
export function adTable(range: DateRange, now: Date, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig(), h: Hierarchy = hierarchy(), th: ThresholdSet = thresholdSet(now, h, cfg, biz)): AdTableData {
  const o = adOutcomes(range.start, range.end, h, cfg, biz);
  const trailing = trailingOutcomes(now, h, cfg, biz);
  const accounts = new Map(orderedAccounts(cfg).map((a) => [a.id, a]));
  const rowsById = new Map<string, AdTableRow>();
  for (const [id, out] of o.ads) rowsById.set(id, adRow(id, h.ads.get(id), out, o, accounts, biz, now, cfg, h, trailing));
  const rows = [...rowsById.values()].filter((r) => r.known);
  judge(rows, th, biz);
  rows.sort(sortBySubs);
  // Active (decision #116): cheapest trailing cost per won first (then cheapest submission); the best badges go to the three cheapest trailing costs per won at or under the cost-per-won threshold for the ad's majority type, no tracking gap.
  const nul = (v: number | null | undefined) => (v === null || v === undefined ? 1 : 0);
  const active = rows.filter((r) => r.status === "ACTIVE").sort((x, y) => nul(x.cpwTrailing) - nul(y.cpwTrailing) || (x.cpwTrailing ?? 0) - (y.cpwTrailing ?? 0) || nul(x.cps) - nul(y.cps) || (x.cps ?? 0) - (y.cps ?? 0) || (y.spend ?? 0) - (x.spend ?? 0) || x.name.localeCompare(y.name));
  active.filter((r) => r.cpwTrailing !== null && r.cpwTrailing !== undefined && r.vsCpwTarget === "under" && !r.trackingGap).slice(0, 3).forEach((r, i) => (r.best = i + 1));
  const enrollments = rows.filter((r) => r.won > 0).sort((x, y) => y.won - x.won || (x.cpw ?? Infinity) - (y.cpw ?? Infinity) || x.name.localeCompare(y.name));
  const views = { ad: viewRows(o, h, "ad", rowsById, accounts, biz, cfg, now, trailing), adset: viewRows(o, h, "adset", rowsById, accounts, biz, cfg, now, trailing), campaign: viewRows(o, h, "campaign", rowsById, accounts, biz, cfg, now, trailing) };
  const coverage = { contacts: o.leads.length, withAdId: 0, adsetOnly: 0, campaignOnly: 0, none: 0 };
  for (const c of o.leads) {
    const a = o.attribution.get(c.id);
    if (a?.level === "ad") coverage.withAdId += 1;
    else if (a?.level === "adset") coverage.adsetOnly += 1;
    else if (a?.level === "campaign") coverage.campaignOnly += 1;
    else coverage.none += 1;
  }
  const spendTotals = { ad: 0, adset: 0, campaign: 0 } as Record<ViewLevel, number>;
  for (const v of ["ad", "adset", "campaign"] as ViewLevel[]) spendTotals[v] = views[v].reduce((s, r) => s + (r.spend ?? 0), 0);
  const unknownWons: UnknownWon[] = [];
  const pipelineLabel = (id: string) => (id === mappingConfig.programs.army.pipelineId ? mappingConfig.programs.army.label : id === mappingConfig.programs.veteran.pipelineId ? mappingConfig.programs.veteran.label : id);
  for (const w of o.wons) {
    const c = w.contactId ? o.contacts.get(w.contactId) : undefined;
    const t = c ? (o.types.get(c.id)?.type ?? "unknown") : "unknown";
    if (t !== "unknown") continue;
    const a = c ? o.attribution.get(c.id) : undefined;
    unknownWons.push({ contactId: w.contactId ?? w.opportunityId, name: c?.name ?? null, wonAt: w.wonAt, pipeline: pipelineLabel(w.pipelineId), tags: c ? parseTags(c.tags) : [], adName: a?.adId ? (h.ads.get(a.adId)?.displayName ?? `…${a.adId.slice(-6)}`) : null, owner: w.userId ? (salesReps.find((r) => r.userId === w.userId)?.name ?? w.userId) : null });
  }
  const coarseWon = [...o.coarse.values()].reduce((s, c) => s + sumC(c.won), 0);
  const placedWon = [...o.placed.values()].reduce((s, c) => s + sumC(c.won), 0);
  const unplacedWon = sumC(o.outside.won);
  return {
    rows,
    active,
    enrollments,
    views,
    thresholds: th,
    attributionNote: attributionNote(biz),
    smallTestSpend: biz.thresholds.smallTestSpend,
    trackingGapBelow: biz.thresholds.trackingGapBelow,
    confidenceRule: biz.thresholds.confidence,
    trailingText: trailingWindowText(now, biz),
    trailingDays: biz.thresholds.trailingDays,
    coverage,
    totals: { leads: o.leads.length, submissions: o.ledger.length, won: o.wons.length, spend: spendTotals },
    unknownWons,
    wonElsewhere: { coarse: coarseWon, placed: placedWon, unplaced: unplacedWon, total: o.wons.length },
    outcomes: o,
  };
}

// ---- cohort: leads created in the range → their outcomes to date -------------------------------------

export interface CohortData {
  rows: AdTableRow[];
  maturing: boolean;
  maturingDays: number;
  newAdDays: number;
  trailingDays: number;
  trailingText: string;
  totals: { leads: number; submissions: number; won: number };
  /** Median days from lead created to won for the cohort's wons to date, by type (decision #116). */
  daysToWon: DaysToWon;
}

/** Leads created in the range, by ad: their submissions and wons up to now, with the trailing cost per won and (for new ads) submissions per $1,000. */
export function cohortByAd(range: DateRange, now: Date, table: AdTableData, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig(), h: Hierarchy = hierarchy()): CohortData {
  const o = table.outcomes;
  const cohort = new Set(o.leads.map((c) => c.id));
  const toDateEnd = new Date(Math.max(now.getTime(), range.end.getTime()));
  const ledger = submissionLedger(range.start, toDateEnd).filter((l) => l.contactId && cohort.has(l.contactId));
  const wons = wonEventsBetween(range.start, toDateEnd).filter((w) => w.contactId && cohort.has(w.contactId));
  const rows = new Map<string, AdTableRow>();
  for (const r of table.rows) {
    if (r.leads === 0 || !r.id) continue;
    const c: AdTableRow = { ...r, best: null, flagged: false, flagReason: null, cohortSubmissions: 0, cohortWon: 0, cohortWonArmy: 0, cohortWonVeteran: 0, cohortWonUnknown: 0 };
    c.subsPerThousand = r.daysRunning !== null && r.daysRunning < biz.thresholds.newAdDays && r.spend !== null ? perThousand(r.submissions, r.spend) : null;
    rows.set(r.id, c);
  }
  const adOf = (contactId: string | null): string | null => {
    const a = contactId ? o.attribution.get(contactId) : undefined;
    return a?.level === "ad" && a.known && a.adId ? a.adId : null;
  };
  for (const l of ledger) {
    const r = rows.get(adOf(l.contactId) ?? "");
    if (r) r.cohortSubmissions = (r.cohortSubmissions ?? 0) + 1;
  }
  for (const w of wons) {
    const r = rows.get(adOf(w.contactId) ?? "");
    if (!r) continue;
    r.cohortWon = (r.cohortWon ?? 0) + 1;
    const t = w.contactId ? (o.types.get(w.contactId)?.type ?? "unknown") : "unknown";
    if (t === "army") r.cohortWonArmy = (r.cohortWonArmy ?? 0) + 1;
    else if (t === "veteran") r.cohortWonVeteran = (r.cohortWonVeteran ?? 0) + 1;
    else r.cohortWonUnknown = (r.cohortWonUnknown ?? 0) + 1;
  }
  const maturing = cohortMaturing(range.end.getTime(), now.getTime(), biz.thresholds.cohortMaturingDays);
  const list = [...rows.values()].map((r) => ({ ...r, maturing, cps: r.spend !== null && r.spend > 0 && (r.cohortSubmissions ?? 0) > 0 ? r.spend / (r.cohortSubmissions as number) : null, cpw: r.spend !== null && r.spend > 0 && (r.cohortWon ?? 0) > 0 ? r.spend / (r.cohortWon as number) : null }));
  list.sort((a, b) => (b.cohortSubmissions ?? 0) - (a.cohortSubmissions ?? 0) || b.leads - a.leads || a.name.localeCompare(b.name));
  return {
    rows: list,
    maturing,
    maturingDays: biz.thresholds.cohortMaturingDays,
    newAdDays: biz.thresholds.newAdDays,
    trailingDays: biz.thresholds.trailingDays,
    trailingText: fmtRangeShort(new Date(now.getTime() - biz.thresholds.trailingDays * 86_400_000), now, true),
    totals: { leads: list.reduce((s, r) => s + r.leads, 0), submissions: ledger.filter((l) => adOf(l.contactId)).length, won: wons.filter((w) => adOf(w.contactId)).length },
    daysToWon: daysToWonOf(wons, o.contacts, o.types),
  };
}

// ---- fatigue: the last N days against the N before -----------------------------------------------------

export interface FatigueData {
  rows: AdTableRow[];
  windowDays: number;
  windowText: string;
  priorText: string;
  rule: { frequencyAbove: number; ctrDropPct: number };
}

/** Per ad with spend in either window: frequency, CTR and CPM over the last N days (ending the range's last day, or yesterday's data when the range runs to today) against the N days before, and the cost per submission in each. */
export function fatigueByAd(range: DateRange, now: Date, table: AdTableData, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig(), h: Hierarchy = hierarchy()): FatigueData {
  const days = biz.thresholds.fatigue.windowDays;
  const lastDayKey = dayKeysOf(range).until;
  const todayKey = nyDayKey(now);
  const endDay = parseNyDay(lastDayKey < todayKey ? lastDayKey : todayKey) as Date;
  const end = addDays(endDay, 1);
  const start = addDays(end, -days);
  const priorStart = addDays(start, -days);
  const cur = adOutcomes(start, end, h, cfg, biz);
  const prior = adOutcomes(priorStart, start, h, cfg, biz);
  const accounts = new Map(orderedAccounts(cfg).map((a) => [a.id, a]));
  const ids = new Set<string>([...cur.meta.keys(), ...prior.meta.keys()].filter((id) => (cur.meta.get(id)?.spend ?? 0) > 0 || (prior.meta.get(id)?.spend ?? 0) > 0));
  const rows: AdTableRow[] = [];
  for (const id of ids) {
    const ad = h.ads.get(id);
    if (!ad) continue;
    const base = table.rows.find((r) => r.id === id) ?? adRow(id, ad, cur.ads.get(id) ?? emptyOutcome(), cur, accounts, biz, now, cfg, h, trailingOutcomes(now, h, cfg, biz));
    const tc = cur.meta.get(id);
    const tp = prior.meta.get(id);
    const cSubs = sumC((cur.ads.get(id) ?? emptyOutcome()).submissions);
    const pSubs = sumC((prior.ads.get(id) ?? emptyOutcome()).submissions);
    const r: AdTableRow = { ...base, best: null, flagged: false, flagReason: null };
    r.spendWindow = tc?.spend ?? 0;
    r.frequency = tc ? freqOf(tc) : null;
    r.ctr = tc ? ctrOf(tc) : null;
    r.ctrPrior = tp ? ctrOf(tp) : null;
    r.cpm = tc ? cpmOf(tc) : null;
    r.cpsWindow = tc && tc.spend > 0 && cSubs > 0 ? tc.spend / cSubs : null;
    r.cpsPrior = tp && tp.spend > 0 && pSubs > 0 ? tp.spend / pSubs : null;
    r.fatigue = fatigueOf(r.frequency, r.ctr, r.ctrPrior, biz.thresholds.fatigue);
    rows.push(r);
  }
  rows.sort((a, b) => Number(b.fatigue) - Number(a.fatigue) || (b.spendWindow ?? 0) - (a.spendWindow ?? 0) || a.name.localeCompare(b.name));
  return { rows, windowDays: days, windowText: fmtRangeShort(start, end, true), priorText: fmtRangeShort(priorStart, start, true), rule: biz.thresholds.fatigue };
}

// ---- rep by ad -------------------------------------------------------------------------------------------

export interface RepAdRow {
  rep: string;
  repId: string | null;
  adId: string | null;
  ad: string;
  account: string | null;
  leads: number;
  army: number;
  veteran: number;
  unknown: number;
  appointments: number;
  held: number;
  submissions: number;
  won: number;
  lost: number;
}

/** Leads created in the range by the rep assigned to them and the ad they came from, with appointments, submissions and wons to date and lost. The rep is the contact's assigned user in GHL (decision #116), else the owner of its live opportunity; "Unassigned" when neither. */
export function repByAd(range: DateRange, now: Date, table: AdTableData, h: Hierarchy = hierarchy()): { rows: RepAdRow[]; reps: string[] } {
  const o = table.outcomes;
  const toDateEnd = new Date(Math.max(now.getTime(), range.end.getTime()));
  const cohort = new Set(o.leads.map((c) => c.id));
  const subs = new Map<string, number>();
  for (const l of submissionLedger(range.start, toDateEnd)) if (l.contactId && cohort.has(l.contactId)) subs.set(l.contactId, (subs.get(l.contactId) ?? 0) + 1);
  const wons = new Map<string, number>();
  for (const w of wonEventsBetween(range.start, toDateEnd)) if (w.contactId && cohort.has(w.contactId)) wons.set(w.contactId, (wons.get(w.contactId) ?? 0) + 1);
  const repName = (id: string | null): string => (id ? (salesReps.find((r) => r.userId === id)?.name ?? "Other user") : "Unassigned");
  const accountOf = new Map(table.rows.map((r) => [r.id, r.accountLabel]));
  const rows = new Map<string, RepAdRow>();
  for (const c of o.leads) {
    const a = o.attribution.get(c.id);
    const adId = a?.level === "ad" && a.known && a.adId ? a.adId : null;
    const ad = adId ? h.ads.get(adId) : undefined;
    const owner = c.assigned_to || o.owners.get(c.id) || null;
    const key = `${owner ?? "-"}|${adId ?? "-"}`;
    let r = rows.get(key);
    if (!r) {
      r = { rep: repName(owner), repId: owner, adId, ad: ad ? ad.displayName : adId ? `…${adId.slice(-6)}` : "No ad id on the contact", account: adId ? (accountOf.get(adId) ?? null) : null, leads: 0, army: 0, veteran: 0, unknown: 0, appointments: 0, held: 0, submissions: 0, won: 0, lost: 0 };
      rows.set(key, r);
    }
    const t = o.types.get(c.id)?.type ?? "unknown";
    r.leads += 1;
    r[t] += 1;
    const ap = o.appts.get(c.id);
    if (ap) {
      r.appointments += ap.booked;
      r.held += ap.held;
    }
    r.submissions += subs.get(c.id) ?? 0;
    r.won += wons.get(c.id) ?? 0;
    if (o.lost.has(c.id)) r.lost += 1;
  }
  const list = [...rows.values()].sort((a, b) => b.leads - a.leads || a.rep.localeCompare(b.rep) || a.ad.localeCompare(b.ad));
  return { rows: list, reps: [...new Set(list.map((r) => r.rep))].sort() };
}

// ---- the cards -------------------------------------------------------------------------------------

export interface AccountCard {
  /** Masked id ("act_…1998"); the full id never reaches the page. */
  masked: string;
  label: string;
  split: SplitTotals;
  prev: SplitTotals;
  metrics: Record<Side | "total", SideMetrics>;
  prevMetrics: Record<Side | "total", SideMetrics>;
  /** Ads of the account with spend in the range. */
  adsWithSpend: number;
  /** How the card's leads were attributed (decision #111): by an AD ID on the contact (ad level), by an Adset / Campaign ID only (coarse), or placed on the account by source, form or tag. adLevel + coarse + placed = split.total.leads. */
  attributed: { adLevel: number; coarse: number; placed: number };
  /** The trailing window (decision #116): the headline cost per won per side comes from here, not from the range. */
  trailing: { split: SplitTotals; metrics: Record<Side | "total", SideMetrics>; windowText: string };
  /** The funder's return on the card: Veteran won × its earnings per Veteran won, and that over the card's spend; null when not configured. */
  ngt: { earnings: number | null; roas: number | null };
}

export interface SplitCards {
  accounts: AccountCard[];
  all: AccountCard;
  /** Unplaced: contacts in the range with no usable Meta id that no placement rule could place (outside every card): the funnel's totals minus the cards'. */
  outside: { leads: number; submissions: number; won: number; lost: number; unknownIds: number };
  /** How many of the range's leads each placement rule placed ("none" = Unplaced); leads with a usable Meta id are not counted. */
  placement: Record<PlacementRule, number>;
  coverage: Coverage;
  value: Record<Side, number>;
  rangeLabel: string;
  prevLabel: string;
  /** True when the range is in progress (its won and ROAS changes against the prior period are "early"). */
  partial: boolean;
  trailingText: string;
  trailingDays: number;
  /** Median days from lead created to won for the wons landed in the range (every card), by type. */
  daysToWon: DaysToWon;
  earnsPerWon: number | null;
  /** The spend rule in one line (the cards' label). */
  spendRule: string;
}

export const SPEND_RULE_LABEL = "spend by ad; tracking-gap spend assigned to no-id leads";

function metricsFor(s: SplitTotals): Record<Side | "total", SideMetrics> {
  return { army: metricsOf(s.army), veteran: metricsOf(s.veteran), total: metricsOf(s.total) };
}

type AccountSplit = { split: SplitTotals; adsWithSpend: number; attributed: { adLevel: number; coarse: number; placed: number } };

/** The split per account for one window, keyed by account id (decision #116, spend by ad): each ad's spend by its own leads' types; a tracking-gap ad's spend assigned to the account's no-id leads (contacts known only to its ad set or campaign, and leads placed on it) by their type shares; lead-count share only as the fallback. */
function accountSplits(o: OutcomeSet, h: Hierarchy, accounts: { id: string }[], biz: BusinessConfig): Map<string, AccountSplit> {
  const adsBy = new Map<string, AdForSplit[]>();
  const ids = new Set<string>(accounts.map((a) => a.id));
  for (const [adId, ad] of o.ads) {
    const accountId = h.ads.get(adId)?.accountId;
    if (!accountId) continue;
    ids.add(accountId);
    const list = adsBy.get(accountId) ?? [];
    list.push({ out: ad, metaLeads: o.meta.get(adId)?.leads ?? 0 });
    adsBy.set(accountId, list);
  }
  for (const id of o.coarse.keys()) ids.add(id);
  for (const id of o.placed.keys()) ids.add(id);
  const out = new Map<string, AccountSplit>();
  for (const id of ids) {
    const ads = adsBy.get(id) ?? [];
    const extras: AdOutcome[] = [];
    const coarse = o.coarse.get(id);
    const placed = o.placed.get(id);
    if (coarse) extras.push(coarse);
    if (placed) extras.push(placed);
    out.set(id, {
      split: accountSplitByAd(ads, extras, biz.enrollmentValue, biz.thresholds.trackingGapBelow),
      adsWithSpend: ads.filter((a) => a.out.spend > 0).length,
      attributed: { adLevel: ads.reduce((n, a) => n + sumCounts(a.out.leads), 0), coarse: coarse ? sumCounts(coarse.leads) : 0, placed: placed ? sumCounts(placed.leads) : 0 },
    });
  }
  return out;
}

/** The per-account cards and the All accounts card for the range, with the prior period for the deltas. */
export function splitCards(range: DateRange, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig(), h: Hierarchy = hierarchy(), now: Date = new Date()): SplitCards {
  const value = biz.enrollmentValue;
  const perWon = biz.funder.earnsPerWon.veteran;
  const accounts = orderedAccounts(cfg);
  const cur = adOutcomes(range.start, range.end, h, cfg, biz);
  const prev = adOutcomes(range.prevStart, range.prevEnd, h, cfg, biz);
  const curBy = accountSplits(cur, h, accounts, biz);
  const prevBy = accountSplits(prev, h, accounts, biz);
  const trailingText = trailingWindowText(now, biz);
  const trailBy = accountSplits(trailingOutcomes(now, h, cfg, biz), h, accounts, biz);
  const trailingOf = (sp: SplitTotals | undefined): AccountCard["trailing"] => ({ split: sp ?? emptySplit(), metrics: metricsFor(sp ?? emptySplit()), windowText: trailingText });
  const ngtOf = (sp: SplitTotals): AccountCard["ngt"] => (perWon === null ? { earnings: null, roas: null } : { earnings: sp.veteran.won * perWon, roas: sp.total.spend > 0 ? (sp.veteran.won * perWon) / sp.total.spend : null });
  const ids = [...new Set([...accounts.map((a) => a.id), ...curBy.keys(), ...prevBy.keys()])];
  const cards: AccountCard[] = ids.map((id) => {
    const meta = accounts.find((a) => a.id === id);
    const none: AccountSplit = { split: emptySplit(), adsWithSpend: 0, attributed: { adLevel: 0, coarse: 0, placed: 0 } };
    const c = curBy.get(id) ?? none;
    const p = prevBy.get(id) ?? none;
    return { masked: meta?.masked ?? maskAccountId(id), label: meta?.label ?? accountDisplay(id, null, cfg), split: c.split, prev: p.split, metrics: metricsFor(c.split), prevMetrics: metricsFor(p.split), adsWithSpend: c.adsWithSpend, attributed: c.attributed, trailing: trailingOf(trailBy.get(id)?.split), ngt: ngtOf(c.split) };
  });
  const allSplit = sumSplits(cards.map((c) => c.split));
  const allPrev = sumSplits(cards.map((c) => c.prev));
  const all: AccountCard = {
    masked: "all",
    label: "All accounts",
    split: allSplit,
    prev: allPrev,
    metrics: metricsFor(allSplit),
    prevMetrics: metricsFor(allPrev),
    adsWithSpend: cards.reduce((s, c) => s + c.adsWithSpend, 0),
    attributed: { adLevel: cards.reduce((s, c) => s + c.attributed.adLevel, 0), coarse: cards.reduce((s, c) => s + c.attributed.coarse, 0), placed: cards.reduce((s, c) => s + c.attributed.placed, 0) },
    trailing: trailingOf(sumSplits(cards.map((c) => c.trailing.split))),
    ngt: ngtOf(allSplit),
  };
  const o = cur.outside;
  return {
    accounts: cards,
    all,
    outside: { leads: sumC(o.leads), submissions: sumC(o.submissions), won: sumC(o.won), lost: sumC(o.lost), unknownIds: cur.unknownIds },
    placement: cur.placementCounts,
    coverage: cur.coverage,
    value,
    rangeLabel: range.label,
    prevLabel: fmtRangeShort(range.prevStart, range.prevEnd, true),
    partial: range.partial,
    trailingText,
    trailingDays: biz.thresholds.trailingDays,
    daysToWon: daysToWonOf(cur.wons, cur.contacts, cur.types),
    earnsPerWon: perWon,
    spendRule: SPEND_RULE_LABEL,
  };
}

// ---- NGT (the funder) ------------------------------------------------------------------------------

export interface NgtMonth extends MonthWindow {
  split: SplitTotals;
  metrics: Record<Side | "total", SideMetrics>;
  /** What the funder earned: Veteran won x its earnings per Veteran won; null when that figure is not configured. */
  earnings: number | null;
  /** earnings / the spend funded in the window. */
  earningsRoas: number | null;
}

export interface NgtData {
  name: string;
  since: string;
  sinceLabel: string;
  covers: string;
  earnsFrom: Side[];
  /** Day keys the figures cover (the funder's first day to today). */
  until: string;
  months: NgtMonth[];
  total: SplitTotals;
  metrics: Record<Side | "total", SideMetrics>;
  /** Veteran spend / total spend (by outcome share). */
  veteranShare: number | null;
  /** Army + unattributed spend. */
  notEarningSpend: number;
  value: Record<Side, number>;
  /** The funder's earnings per Veteran won (config), its earnings to date and the ROAS on the spend it funded. */
  earnsPerWon: number | null;
  earnings: number | null;
  earningsRoas: number | null;
  /** Veterans that came from Army-targeted ads (ads whose leads since the funder's first day are mostly Army): leads, submissions and wons (decision #116). */
  vetFromArmyAds: { ads: number; leads: number; submissions: number; won: number };
}

/** The window's instants: the day's start in New York, and the day after the last day. */
function windowRange(w: MonthWindow): { start: Date; end: Date } {
  const start = parseNyDay(w.since) as Date;
  const end = addDays(parseNyDay(w.until) as Date, 1);
  return { start, end };
}

const earningsOf = (vetWon: number, spend: number, perWon: number | null): { earnings: number | null; earningsRoas: number | null } => {
  if (perWon === null) return { earnings: null, earningsRoas: null };
  const e = vetWon * perWon;
  return { earnings: e, earningsRoas: spend > 0 ? e / spend : null };
};

function ngtMonthFor(w: MonthWindow, h: Hierarchy, cfg: MarketingConfig, biz: BusinessConfig): NgtMonth {
  const { start, end } = windowRange(w);
  const o = adOutcomes(start, end, h, cfg, biz);
  const split = sumSplits([...accountSplits(o, h, orderedAccounts(cfg), biz).values()].map((x) => x.split));
  return { ...w, split, metrics: metricsFor(split), ...earningsOf(split.veteran.won, split.total.spend, biz.funder.earnsPerWon.veteran) };
}

/** The funder's name, first day and what it covers (config/marketing-business.json), without computing any figure. */
export function funderInfo(biz: BusinessConfig = businessConfig()): Pick<NgtData, "name" | "since" | "sinceLabel" | "covers" | "earnsFrom" | "value" | "earnsPerWon"> {
  const sinceDate = parseNyDay(biz.funder.since);
  return {
    name: biz.funder.name,
    since: biz.funder.since,
    sinceLabel: sinceDate ? sinceDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }) : biz.funder.since,
    covers: biz.funder.covers,
    earnsFrom: biz.funder.earnsFrom,
    value: biz.enrollmentValue,
    earnsPerWon: biz.funder.earnsPerWon.veteran,
  };
}

/** Spend funded since the funder's first day, month by month and in total, split by lead outcome share, with the funder's own return. Every connected ad account counts. */
export function ngtData(now: Date, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig(), h: Hierarchy = hierarchy()): NgtData {
  const until = nyDayKey(now);
  const months = monthWindows(biz.funder.since, until).map((w) => ngtMonthFor(w, h, cfg, biz));
  const total = sumSplits(months.map((m) => m.split));
  const whole = adOutcomes(parseNyDay(biz.funder.since) ?? now, now, h, cfg, biz);
  const vetFromArmyAds = { ads: 0, leads: 0, submissions: 0, won: 0 };
  for (const ad of whole.ads.values()) {
    if (majorityType(ad.leads) !== "army") continue;
    vetFromArmyAds.ads += 1;
    vetFromArmyAds.leads += ad.leads.veteran;
    vetFromArmyAds.submissions += ad.submissions.veteran;
    vetFromArmyAds.won += ad.won.veteran;
  }
  return {
    ...funderInfo(biz),
    until,
    months,
    total,
    metrics: metricsFor(total),
    veteranShare: total.total.spend > 0 ? total.veteran.spend / total.total.spend : null,
    notEarningSpend: total.army.spend + total.unattributed.spend,
    ...earningsOf(total.veteran.won, total.total.spend, biz.funder.earnsPerWon.veteran),
    vetFromArmyAds,
  };
}

/** One month of the NGT figures ("YYYY-MM"), clipped to the funder's first day and to today; null for a month outside that span. */
export function ngtMonth(monthKey: string, now: Date, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig()): NgtMonth | null {
  const w = monthWindow(monthKey, biz.funder.since, nyDayKey(now));
  return w ? ngtMonthFor(w, hierarchy(), cfg, biz) : null;
}

export { unknownTypeSpend };

// ---- month to date (the emails) -------------------------------------------------------------------

export interface MtdMarketing {
  rangeText: string;
  split: SplitTotals;
  metrics: Record<Side | "total", SideMetrics>;
  /** The three cheapest active ads by cost per submission (ads with a submission, no tracking gap). */
  topAds: { name: string; campaign: string | null; account: string; spend: number; submissions: number; cps: number; cpwTrailing: number | null; confidence: Confidence; vsTarget: AdTableRow["vsTarget"] }[];
  flagged: { name: string; account: string; spend: number; reason: string }[];
  trackingGaps: { name: string; account: string; matchRate: number }[];
  outside: SplitCards["outside"];
  /** Leads by placement rule this month (no usable Meta id), and how the All accounts card's leads were attributed. */
  placement: Record<PlacementRule, number>;
  attributed: AccountCard["attributed"];
  value: Record<Side, number>;
  /** The thresholds in force, in words (decision #116: one set for every account; cost per won per lead type). */
  thresholds: { account: string; cps: string; cpwVeteran?: string; cpwArmy?: string }[];
  typeRule: string;
}

/** Month-to-date spend and outcomes for the Sunday and Wednesday emails. */
export function monthToDate(now: Date, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig()): MtdMarketing {
  const range = resolveRange("this_month", now);
  const h = hierarchy();
  const cards = splitCards(range, cfg, biz, h, now);
  const table = adTable(range, now, cfg, biz, h);
  return {
    rangeText: fmtRangeShort(range.start, range.end, true),
    split: cards.all.split,
    metrics: cards.all.metrics,
    topAds: table.active
      .filter((r) => r.cps !== null && !r.trackingGap)
      .slice(0, 3)
      .map((r) => ({ name: r.name, campaign: r.campaignName, account: r.accountLabel ?? "—", spend: r.spend ?? 0, submissions: r.submissions, cps: r.cps as number, cpwTrailing: r.cpwTrailing ?? null, confidence: r.confidence, vsTarget: r.vsTarget })),
    flagged: table.active.filter((r) => r.flagged).map((r) => ({ name: r.name, account: r.accountLabel ?? "—", spend: r.spend ?? 0, reason: r.flagReason ?? "" })),
    trackingGaps: table.active.filter((r) => r.trackingGap).map((r) => ({ name: r.name, account: r.accountLabel ?? "—", matchRate: r.matchRate as number })),
    outside: cards.outside,
    placement: cards.placement,
    attributed: cards.all.attributed,
    value: biz.enrollmentValue,
    thresholds: [{ account: "every ad account", cps: thresholdText(table.thresholds.cps), cpwVeteran: thresholdText(table.thresholds.cpwVeteran), cpwArmy: thresholdText(table.thresholds.cpwArmy) }],
    typeRule: "Lead type by the pipeline of the contact's most recently updated opportunity (Army CA → Army, Veteran G.I. Bill → Veteran); tags only when there is no opportunity.",
  };
}
