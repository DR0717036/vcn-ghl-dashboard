// The Army vs Veteran split, the per-account cards, the Active ads and
// Enrollments by ad tables, the NGT (funder) section and the month-to-date
// figures for the emails (owner request 2026-12-16; docs/DECISIONS.md #108).
// Reads the local cache only: contacts (with the Meta ids the sync stores),
// the submission ledger, the won events, the live opportunities (for Lost)
// and the Meta tables. Nothing here calls GHL or Meta.
//
// Attribution is the same join as the By ad table (src/lib/marketing/adjoin.ts):
// a contact's AD ID first, then its Adset ID, then its Campaign ID. Only
// contacts that reach a Meta ad take part in the spend split (spend is per
// ad); contacts known only to an ad set or campaign add to that account's
// counts without spend; contacts with no Meta id at all are outside the
// cards and reported as such. The split arithmetic is src/lib/marketing/split.ts.

import { getDb } from "@/lib/db";
import { addDays, fmtRangeShort, nyDayKey, parseNyDay, resolveRange, type DateRange } from "@/lib/dates";
import { wonEventsBetween } from "@/lib/commission";
import { mappingConfig } from "@/lib/mapping-config";
import { maskAccountId } from "@/lib/meta/env";
import { metaAccountsList } from "@/lib/meta/store";
import { submissionLedger } from "@/lib/submissions";
import { joinContact, type AdIndex, type Attribution } from "@/lib/marketing/adjoin";
import { businessConfig, type BusinessConfig } from "@/lib/marketing/business";
import { accountConfig, groupForContact, marketingConfig, type MarketingConfig } from "@/lib/marketing/config";
import { accountDisplay, dayKeysOf, metaByObject, NO_GROUP } from "@/lib/marketing/data";
import { addSplit, emptyOutcome, emptySplit, leadTypeOf, metricsOf, monthWindow, monthWindows, splitAd, sumSplits, taggedBoth, type AdOutcome, type Counts, type LeadType, type MonthWindow, type Side, type SideMetrics, type SplitTotals } from "@/lib/marketing/split";

// ---- the Meta hierarchy --------------------------------------------------------------------------

export interface AdInfo {
  id: string;
  accountId: string;
  adsetId: string | null;
  campaignId: string | null;
  name: string | null;
  adsetName: string | null;
  campaignName: string | null;
  effectiveStatus: string | null;
  createdTime: string | null;
  thumbnail: string | null;
  dailyBudget: number | null;
  lifetimeBudget: number | null;
  /** Where the budget sits: the ad set, or the campaign (campaign budget), or nowhere known. */
  budgetFrom: "adset" | "campaign" | null;
}

interface Hierarchy {
  ads: Map<string, AdInfo>;
  index: AdIndex;
}

type AdRow = { id: string; account_id: string; campaign_id: string | null; adset_id: string | null; name: string | null; effective_status: string | null; created_time: string | null; thumbnail_url: string | null };
type AdsetRow = { id: string; account_id: string; campaign_id: string | null; name: string | null; daily_budget: number | null; lifetime_budget: number | null };
type CampaignRow = { id: string; account_id: string; name: string | null; daily_budget: number | null; lifetime_budget: number | null };

function hierarchy(): Hierarchy {
  const db = getDb();
  const adsets = new Map((db.prepare(`SELECT id, account_id, campaign_id, name, daily_budget, lifetime_budget FROM meta_adsets`).all() as unknown as AdsetRow[]).map((r) => [r.id, r]));
  const campaigns = new Map((db.prepare(`SELECT id, account_id, name, daily_budget, lifetime_budget FROM meta_campaigns`).all() as unknown as CampaignRow[]).map((r) => [r.id, r]));
  const ads = new Map<string, AdInfo>();
  for (const r of db.prepare(`SELECT id, account_id, campaign_id, adset_id, name, effective_status, created_time, thumbnail_url FROM meta_ads`).all() as unknown as AdRow[]) {
    const as = r.adset_id ? adsets.get(r.adset_id) : undefined;
    const campaignId = r.campaign_id ?? as?.campaign_id ?? null;
    const cp = campaignId ? campaigns.get(campaignId) : undefined;
    const adsetHasBudget = Boolean(as && (as.daily_budget !== null || as.lifetime_budget !== null));
    const campaignHasBudget = Boolean(cp && (cp.daily_budget !== null || cp.lifetime_budget !== null));
    ads.set(r.id, {
      id: r.id,
      accountId: r.account_id,
      adsetId: r.adset_id,
      campaignId,
      name: r.name,
      adsetName: as?.name ?? null,
      campaignName: cp?.name ?? null,
      effectiveStatus: r.effective_status,
      createdTime: r.created_time,
      thumbnail: r.thumbnail_url,
      dailyBudget: adsetHasBudget ? (as?.daily_budget ?? null) : campaignHasBudget ? (cp?.daily_budget ?? null) : null,
      lifetimeBudget: adsetHasBudget ? (as?.lifetime_budget ?? null) : campaignHasBudget ? (cp?.lifetime_budget ?? null) : null,
      budgetFrom: adsetHasBudget ? "adset" : campaignHasBudget ? "campaign" : null,
    });
  }
  const index: AdIndex = {
    ads: new Map([...ads.values()].map((a) => [a.id, { adsetId: a.adsetId, campaignId: a.campaignId, accountId: a.accountId }])),
    adsets: new Map([...adsets.values()].map((a) => [a.id, { campaignId: a.campaign_id, accountId: a.account_id }])),
    campaigns: new Map([...campaigns.values()].map((c) => [c.id, { accountId: c.account_id }])),
  };
  return { ads, index };
}

// ---- outcomes per ad for a window -----------------------------------------------------------------

type ContactRow = { id: string; tags: string | null; source: string | null; date_added: string; meta_ad_id: string | null; meta_adset_id: string | null; meta_campaign_id: string | null };
const CONTACT_COLS = "id, tags, source, date_added, meta_ad_id, meta_adset_id, meta_campaign_id";

function parseTags(json: string | null): string[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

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

/** Contact ids (created in [start, end)) whose live opportunity has status lost: the Leads band's rule (program pipelines preferred, then the latest updated). */
function lostContacts(start: Date, end: Date): Set<string> {
  const army = mappingConfig.programs.army.pipelineId;
  const vet = mappingConfig.programs.veteran.pipelineId;
  const rows = getDb()
    .prepare(
      `SELECT o.contact_id, o.pipeline_id, o.status, COALESCE(o.updated_at, '') AS updated_at FROM opportunities o JOIN contacts c ON c.id = o.contact_id
        WHERE o.missing_since IS NULL AND c.date_added >= ? AND c.date_added < ?`,
    )
    .all(start.toISOString(), end.toISOString()) as unknown as { contact_id: string; pipeline_id: string; status: string; updated_at: string }[];
  const chosen = new Map<string, { program: boolean; updated: string; status: string }>();
  for (const r of rows) {
    const program = r.pipeline_id === army || r.pipeline_id === vet;
    const cur = chosen.get(r.contact_id);
    if (!cur || (program && !cur.program) || (program === cur.program && r.updated_at > cur.updated)) chosen.set(r.contact_id, { program, updated: r.updated_at, status: r.status });
  }
  const out = new Set<string>();
  for (const [id, c] of chosen) if (c.status === "lost") out.add(id);
  return out;
}

export interface OutcomeSet {
  /** Per Meta ad id: spend for the window and the outcomes of the contacts carrying that AD ID. Ads with spend and no contact are included (zero counts). */
  ads: Map<string, AdOutcome>;
  /** Per ad account id: contacts known only to an ad set or a campaign of the account (no AD ID): counts only, no spend. */
  coarse: Map<string, AdOutcome>;
  /** Contacts with no Meta attribution at all (tag / source only, or ids Meta never sent): counts only. Outside every card. */
  outside: AdOutcome;
  /** Contacts whose ids point at an ad / ad set / campaign Meta never sent, so no account is known: part of `outside`. */
  unknownIds: number;
  coverage: { leads: number; army: number; veteran: number; unknown: number; taggedBoth: number };
}

/** Everything per ad for [start, end): spend (Meta's day keys for the window), leads created, submissions, wons and lost by lead type. */
export function adOutcomes(start: Date, end: Date, h: Hierarchy, cfg: MarketingConfig, biz: BusinessConfig): OutcomeSet {
  const { since, until } = dayKeysOf({ start, end });
  const spend = metaByObject("ad", since, until);
  const ads = new Map<string, AdOutcome>();
  const coarse = new Map<string, AdOutcome>();
  const outside = emptyOutcome();
  const get = (m: Map<string, AdOutcome>, k: string) => {
    let o = m.get(k);
    if (!o) {
      o = emptyOutcome();
      m.set(k, o);
    }
    return o;
  };
  for (const [id, t] of spend) if (t.spend > 0) get(ads, id).spend = t.spend;

  const leads = getDb().prepare(`SELECT ${CONTACT_COLS} FROM contacts WHERE date_added >= ? AND date_added < ?`).all(start.toISOString(), end.toISOString()) as unknown as ContactRow[];
  const ledger = submissionLedger(start, end);
  const wons = wonEventsBetween(start, end);
  const others = contactsById([...ledger.map((l) => l.contactId), ...wons.map((w) => w.contactId)]);
  for (const c of leads) others.set(c.id, c);
  const lost = lostContacts(start, end);

  const attr = new Map<string, Attribution>();
  const join = (c: ContactRow): Attribution => {
    let a = attr.get(c.id);
    if (!a) {
      const tags = parseTags(c.tags);
      a = joinContact({ adId: c.meta_ad_id, adsetId: c.meta_adset_id, campaignId: c.meta_campaign_id, groupKey: groupForContact(tags.map((t) => t.toLowerCase()), c.source, cfg)?.key ?? NO_GROUP }, h.index);
      attr.set(c.id, a);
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
    return outside;
  };
  const typeOf = (c: ContactRow | undefined): LeadType => (c ? leadTypeOf(parseTags(c.tags), biz.leadTypes) : "unknown");
  const bump = (counts: Counts, t: LeadType) => {
    counts[t] += 1;
  };
  const coverage = { leads: leads.length, army: 0, veteran: 0, unknown: 0, taggedBoth: 0 };
  for (const c of leads) {
    const t = typeOf(c);
    coverage[t] += 1;
    if (taggedBoth(parseTags(c.tags), biz.leadTypes)) coverage.taggedBoth += 1;
    const o = target(c);
    bump(o.leads, t);
    if (lost.has(c.id)) bump(o.lost, t);
  }
  for (const l of ledger) {
    const c = l.contactId ? others.get(l.contactId) : undefined;
    bump(target(c).submissions, typeOf(c));
  }
  for (const w of wons) {
    const c = w.contactId ? others.get(w.contactId) : undefined;
    bump(target(c).won, typeOf(c));
  }
  return { ads, coarse, outside, unknownIds, coverage };
}

// ---- the cards -------------------------------------------------------------------------------------

export interface SideBlock {
  figures: SplitTotals["total"];
  metrics: SideMetrics;
}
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
}

export interface SplitCards {
  accounts: AccountCard[];
  all: AccountCard;
  /** Contacts in the range with no Meta attribution (outside every card): the funnel's totals minus the cards'. */
  outside: { leads: number; submissions: number; won: number; lost: number; unknownIds: number };
  coverage: OutcomeSet["coverage"];
  value: Record<Side, number>;
  rangeLabel: string;
  prevLabel: string;
}

function metricsFor(s: SplitTotals): Record<Side | "total", SideMetrics> {
  return { army: metricsOf(s.army), veteran: metricsOf(s.veteran), total: metricsOf(s.total) };
}

/** Ad accounts in config order (config/marketing.json), then any other account Meta lists. */
export function orderedAccounts(cfg: MarketingConfig): { id: string; masked: string; label: string }[] {
  const list = metaAccountsList().map((a) => ({ id: a.id, masked: maskAccountId(a.id), label: accountDisplay(a.id, a.name, cfg) }));
  const rank = (id: string) => {
    const i = cfg.accounts.findIndex((a) => a === accountConfig(id, cfg));
    return i < 0 ? 999 : i;
  };
  return list.sort((a, b) => rank(a.id) - rank(b.id) || a.label.localeCompare(b.label));
}

/** The split per account for one window, keyed by account id; `h` and the outcome set are passed in so one page load reads the hierarchy once. */
function accountSplits(o: OutcomeSet, h: Hierarchy, accounts: { id: string }[], value: Record<Side, number>): Map<string, { split: SplitTotals; adsWithSpend: number }> {
  const out = new Map<string, { split: SplitTotals; adsWithSpend: number }>();
  for (const a of accounts) out.set(a.id, { split: emptySplit(), adsWithSpend: 0 });
  for (const [adId, ad] of o.ads) {
    const accountId = h.ads.get(adId)?.accountId;
    if (!accountId) continue;
    let acc = out.get(accountId);
    if (!acc) {
      acc = { split: emptySplit(), adsWithSpend: 0 };
      out.set(accountId, acc);
    }
    addSplit(acc.split, splitAd(ad, value));
    if (ad.spend > 0) acc.adsWithSpend += 1;
  }
  for (const [accountId, c] of o.coarse) {
    let acc = out.get(accountId);
    if (!acc) {
      acc = { split: emptySplit(), adsWithSpend: 0 };
      out.set(accountId, acc);
    }
    const s = splitAd(c, value);
    s.ads = 0; // counts only, not an ad
    addSplit(acc.split, s);
  }
  return out;
}

/** The per-account cards and the All accounts card for the range, with the prior period for the deltas. */
export function splitCards(range: DateRange, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig()): SplitCards {
  const h = hierarchy();
  const value = biz.enrollmentValue;
  const accounts = orderedAccounts(cfg);
  const cur = adOutcomes(range.start, range.end, h, cfg, biz);
  const prev = adOutcomes(range.prevStart, range.prevEnd, h, cfg, biz);
  const curBy = accountSplits(cur, h, accounts, value);
  const prevBy = accountSplits(prev, h, accounts, value);
  // Any account that appears only through its ads (not in meta_accounts) still gets a card.
  const ids = [...new Set([...accounts.map((a) => a.id), ...curBy.keys(), ...prevBy.keys()])];
  const cards: AccountCard[] = ids.map((id) => {
    const meta = accounts.find((a) => a.id === id);
    const c = curBy.get(id) ?? { split: emptySplit(), adsWithSpend: 0 };
    const p = prevBy.get(id) ?? { split: emptySplit(), adsWithSpend: 0 };
    return { masked: meta?.masked ?? maskAccountId(id), label: meta?.label ?? accountDisplay(id, null, cfg), split: c.split, prev: p.split, metrics: metricsFor(c.split), prevMetrics: metricsFor(p.split), adsWithSpend: c.adsWithSpend };
  });
  const allSplit = sumSplits(cards.map((c) => c.split));
  const allPrev = sumSplits(cards.map((c) => c.prev));
  const all: AccountCard = { masked: "all", label: "All accounts", split: allSplit, prev: allPrev, metrics: metricsFor(allSplit), prevMetrics: metricsFor(allPrev), adsWithSpend: cards.reduce((s, c) => s + c.adsWithSpend, 0) };
  const o = cur.outside;
  const sum = (c: Counts) => c.army + c.veteran + c.unknown;
  return {
    accounts: cards,
    all,
    outside: { leads: sum(o.leads), submissions: sum(o.submissions), won: sum(o.won), lost: sum(o.lost), unknownIds: cur.unknownIds },
    coverage: cur.coverage,
    value,
    rangeLabel: range.label,
    prevLabel: fmtRangeShort(range.prevStart, range.prevEnd, true),
  };
}

// ---- active ads ------------------------------------------------------------------------------------

export interface ActiveAdRow {
  id: string;
  name: string;
  adsetName: string | null;
  campaignName: string | null;
  accountLabel: string;
  accountMasked: string;
  status: string;
  dailyBudget: number | null;
  lifetimeBudget: number | null;
  budgetFrom: AdInfo["budgetFrom"];
  /** Days since Meta's created_time for the ad; null when Meta sent none. */
  daysRunning: number | null;
  spend: number;
  leads: number;
  army: number;
  veteran: number;
  unknown: number;
  submissions: number;
  won: number;
  cps: number | null;
  cpw: number | null;
  /** Rank 1–3 by cost per submission among the active ads with a submission. */
  best: number | null;
  /** Spend above twice the account's average cost per submission with no submission. */
  flagged: boolean;
  flagReason: string | null;
  thumbnail: string | null;
}

export interface ActiveAds {
  rows: ActiveAdRow[];
  /** Per account: the average cost per submission the flag compares against (null when the account has no submission in the range). */
  accountAvgCps: { label: string; masked: string; avgCps: number | null; spend: number; submissions: number }[];
}

/** Ads Meta reports as ACTIVE (effective_status), with their figures for the range; sorted by cost per submission, cheapest first. */
export function activeAds(range: DateRange, now: Date, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig()): ActiveAds {
  const h = hierarchy();
  const o = adOutcomes(range.start, range.end, h, cfg, biz);
  const accounts = orderedAccounts(cfg);
  const splits = accountSplits(o, h, accounts, biz.enrollmentValue);
  const avg = new Map<string, number | null>();
  const accountAvgCps = accounts.map((a) => {
    const s = splits.get(a.id)?.split.total ?? emptySplit().total;
    const v = s.spend > 0 && s.submissions > 0 ? s.spend / s.submissions : null;
    avg.set(a.id, v);
    return { label: a.label, masked: a.masked, avgCps: v, spend: s.spend, submissions: s.submissions };
  });
  const rows: ActiveAdRow[] = [];
  for (const ad of h.ads.values()) {
    if (ad.effectiveStatus !== "ACTIVE") continue;
    const out = o.ads.get(ad.id) ?? emptyOutcome();
    const leads = out.leads.army + out.leads.veteran + out.leads.unknown;
    const submissions = out.submissions.army + out.submissions.veteran + out.submissions.unknown;
    const won = out.won.army + out.won.veteran + out.won.unknown;
    const account = accounts.find((a) => a.id === ad.accountId);
    const a = avg.get(ad.accountId) ?? null;
    const flagged = submissions === 0 && a !== null && out.spend > 2 * a;
    const created = ad.createdTime ? Date.parse(ad.createdTime) : NaN;
    rows.push({
      id: ad.id,
      name: ad.name ?? ad.id,
      adsetName: ad.adsetName,
      campaignName: ad.campaignName,
      accountLabel: account?.label ?? accountDisplay(ad.accountId, null, cfg),
      accountMasked: account?.masked ?? maskAccountId(ad.accountId),
      status: ad.effectiveStatus ?? "—",
      dailyBudget: ad.dailyBudget,
      lifetimeBudget: ad.lifetimeBudget,
      budgetFrom: ad.budgetFrom,
      daysRunning: Number.isFinite(created) ? Math.max(0, Math.floor((now.getTime() - created) / 86_400_000)) : null,
      spend: out.spend,
      leads,
      army: out.leads.army,
      veteran: out.leads.veteran,
      unknown: out.leads.unknown,
      submissions,
      won,
      cps: out.spend > 0 && submissions > 0 ? out.spend / submissions : null,
      cpw: out.spend > 0 && won > 0 ? out.spend / won : null,
      best: null,
      flagged,
      flagReason: flagged ? `No submission on ${usd0(out.spend)} of spend; the account's average cost per submission is ${usd0(a as number)} (flag at ${usd0(2 * (a as number))}).` : null,
      thumbnail: ad.thumbnail,
    });
  }
  rows.sort((x, y) => (x.cps === null ? 1 : 0) - (y.cps === null ? 1 : 0) || (x.cps ?? 0) - (y.cps ?? 0) || y.spend - x.spend || x.name.localeCompare(y.name));
  rows.filter((r) => r.cps !== null).slice(0, 3).forEach((r, i) => (r.best = i + 1));
  return { rows, accountAvgCps };
}

const usd0 = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

// ---- enrollments by ad ----------------------------------------------------------------------------

export interface EnrollmentAdRow {
  id: string;
  name: string;
  adsetName: string | null;
  campaignName: string | null;
  accountLabel: string;
  status: string | null;
  spend: number;
  won: number;
  wonArmy: number;
  wonVeteran: number;
  wonUnknown: number;
  cpw: number | null;
  revenue: number;
  roas: number | null;
  thumbnail: string | null;
}

/** Every ad whose contacts produced at least one won in the range, most wons first. */
export function enrollmentsByAd(range: DateRange, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig()): { rows: EnrollmentAdRow[]; totalWon: number; coarseWon: number; outsideWon: number } {
  const h = hierarchy();
  const o = adOutcomes(range.start, range.end, h, cfg, biz);
  const accounts = orderedAccounts(cfg);
  const rows: EnrollmentAdRow[] = [];
  for (const [id, out] of o.ads) {
    const won = out.won.army + out.won.veteran + out.won.unknown;
    if (won === 0) continue;
    const ad = h.ads.get(id);
    const revenue = out.won.army * biz.enrollmentValue.army + out.won.veteran * biz.enrollmentValue.veteran;
    rows.push({
      id,
      name: ad?.name ?? id,
      adsetName: ad?.adsetName ?? null,
      campaignName: ad?.campaignName ?? null,
      accountLabel: ad ? (accounts.find((a) => a.id === ad.accountId)?.label ?? accountDisplay(ad.accountId, null, cfg)) : "—",
      status: ad?.effectiveStatus ?? null,
      spend: out.spend,
      won,
      wonArmy: out.won.army,
      wonVeteran: out.won.veteran,
      wonUnknown: out.won.unknown,
      cpw: out.spend > 0 ? out.spend / won : null,
      revenue,
      roas: out.spend > 0 ? revenue / out.spend : null,
      thumbnail: ad?.thumbnail ?? null,
    });
  }
  rows.sort((x, y) => y.won - x.won || (x.cpw ?? Infinity) - (y.cpw ?? Infinity) || x.name.localeCompare(y.name));
  const sum = (c: Counts) => c.army + c.veteran + c.unknown;
  const coarseWon = [...o.coarse.values()].reduce((s, c) => s + sum(c.won), 0);
  return { rows, totalWon: rows.reduce((s, r) => s + r.won, 0) + coarseWon + sum(o.outside.won), coarseWon, outsideWon: sum(o.outside.won) };
}

// ---- NGT (the funder) ------------------------------------------------------------------------------

export interface NgtMonth extends MonthWindow {
  split: SplitTotals;
  metrics: Record<Side | "total", SideMetrics>;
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
}

/** The window's instants: the day's start in New York, and the day after the last day. */
function windowRange(w: MonthWindow): { start: Date; end: Date } {
  const start = parseNyDay(w.since) as Date;
  const end = addDays(parseNyDay(w.until) as Date, 1);
  return { start, end };
}

function ngtMonthFor(w: MonthWindow, h: Hierarchy, cfg: MarketingConfig, biz: BusinessConfig): NgtMonth {
  const { start, end } = windowRange(w);
  const o = adOutcomes(start, end, h, cfg, biz);
  const split = emptySplit();
  for (const ad of o.ads.values()) addSplit(split, splitAd(ad, biz.enrollmentValue));
  for (const c of o.coarse.values()) {
    const s = splitAd(c, biz.enrollmentValue);
    s.ads = 0;
    addSplit(split, s);
  }
  return { ...w, split, metrics: metricsFor(split) };
}

/** The funder's name, first day and what it covers (config/marketing-business.json), without computing any figure. */
export function funderInfo(biz: BusinessConfig = businessConfig()): Pick<NgtData, "name" | "since" | "sinceLabel" | "covers" | "earnsFrom" | "value"> {
  const sinceDate = parseNyDay(biz.funder.since);
  return {
    name: biz.funder.name,
    since: biz.funder.since,
    sinceLabel: sinceDate ? sinceDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }) : biz.funder.since,
    covers: biz.funder.covers,
    earnsFrom: biz.funder.earnsFrom,
    value: biz.enrollmentValue,
  };
}

/** Spend funded since the funder's first day, month by month and in total, split by lead outcome share. Every connected ad account counts. */
export function ngtData(now: Date, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig()): NgtData {
  const h = hierarchy();
  const until = nyDayKey(now);
  const months = monthWindows(biz.funder.since, until).map((w) => ngtMonthFor(w, h, cfg, biz));
  const total = sumSplits(months.map((m) => m.split));
  return {
    ...funderInfo(biz),
    until,
    months,
    total,
    metrics: metricsFor(total),
    veteranShare: total.total.spend > 0 ? total.veteran.spend / total.total.spend : null,
    notEarningSpend: total.army.spend + total.unattributed.spend,
  };
}

/** One month of the NGT figures ("YYYY-MM"), clipped to the funder's first day and to today; null for a month outside that span. */
export function ngtMonth(monthKey: string, now: Date, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig()): NgtMonth | null {
  const w = monthWindow(monthKey, biz.funder.since, nyDayKey(now));
  return w ? ngtMonthFor(w, hierarchy(), cfg, biz) : null;
}

// ---- month to date (the emails) -------------------------------------------------------------------

export interface MtdMarketing {
  rangeText: string;
  split: SplitTotals;
  metrics: Record<Side | "total", SideMetrics>;
  /** The three cheapest active ads by cost per submission (ads with a submission). */
  topAds: { name: string; campaign: string | null; account: string; spend: number; submissions: number; cps: number }[];
  flagged: { name: string; account: string; spend: number; reason: string }[];
  outside: SplitCards["outside"];
  value: Record<Side, number>;
}

/** Month-to-date spend and outcomes for the Sunday and Wednesday emails. */
export function monthToDate(now: Date, cfg: MarketingConfig = marketingConfig(), biz: BusinessConfig = businessConfig()): MtdMarketing {
  const range = resolveRange("this_month", now);
  const cards = splitCards(range, cfg, biz);
  const act = activeAds(range, now, cfg, biz);
  return {
    rangeText: fmtRangeShort(range.start, range.end, true),
    split: cards.all.split,
    metrics: cards.all.metrics,
    topAds: act.rows.filter((r) => r.cps !== null).slice(0, 3).map((r) => ({ name: r.name, campaign: r.campaignName, account: r.accountLabel, spend: r.spend, submissions: r.submissions, cps: r.cps as number })),
    flagged: act.rows.filter((r) => r.flagged).map((r) => ({ name: r.name, account: r.accountLabel, spend: r.spend, reason: r.flagReason ?? "" })),
    outside: cards.outside,
    value: biz.enrollmentValue,
  };
}
