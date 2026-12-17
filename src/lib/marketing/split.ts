// The Army vs Veteran split by lead outcome share (owner request 2026-12-16;
// docs/DECISIONS.md #108). Pure, no imports, so tests/marketing-split.test.mjs
// can load it directly; the cache reads are in src/lib/marketing/outcomes.ts.
//
// The rule: for each ad, count its GHL leads by type (army, veteran or
// "unknown"; the type itself is decided in src/lib/marketing/rules.ts,
// pipeline first, tags as the fallback) and split the ad's spend in those
// proportions. Unknown leads
// take their share of spend too, reported as "unattributed"; an ad with spend
// and no leads is wholly unattributed. Ad sets, campaigns, accounts and "all
// accounts" are sums of their ads' splits, so the parts always add up to the
// whole. Revenue = won count x the enrollment value of the lead's type (from
// config/marketing-business.json), never GHL's Opportunity Value; ROAS =
// revenue / spend. A won whose contact has no type counts as won but earns no
// revenue here (its value is unknown), and the page says so.

export type Side = "army" | "veteran";
export type LeadType = Side | "unknown";
export const SIDES: Side[] = ["army", "veteran"];

export interface LeadTypeRule {
  /** Lowercase tags that make a contact an Army lead. */
  army: string[];
  /** Lowercase tags that make a contact a Veteran lead. */
  veteran: string[];
}

/** The lead type of a contact from its tags: army, veteran, or unknown (neither, or both: ambiguous). */
export function leadTypeOf(tags: readonly string[] | null | undefined, rule: LeadTypeRule): LeadType {
  const set = new Set((tags ?? []).map((t) => String(t).trim().toLowerCase()));
  const a = rule.army.some((t) => set.has(t));
  const v = rule.veteran.some((t) => set.has(t));
  if (a && v) return "unknown";
  return a ? "army" : v ? "veteran" : "unknown";
}

/** True when the contact carries both an Army and a Veteran tag (counted as unknown). */
export function taggedBoth(tags: readonly string[] | null | undefined, rule: LeadTypeRule): boolean {
  const set = new Set((tags ?? []).map((t) => String(t).trim().toLowerCase()));
  return rule.army.some((t) => set.has(t)) && rule.veteran.some((t) => set.has(t));
}

/** Counts of one outcome by lead type. */
export interface Counts {
  army: number;
  veteran: number;
  unknown: number;
}
export const zeroCounts = (): Counts => ({ army: 0, veteran: 0, unknown: 0 });
export const sumCounts = (c: Counts): number => c.army + c.veteran + c.unknown;

/** One ad's spend and outcomes for a window, before the split. Appointments (booked, and held = showed) are per-ad funnel figures (decision #110); the split itself does not use them. */
export interface AdOutcome {
  spend: number;
  leads: Counts;
  submissions: Counts;
  won: Counts;
  lost: Counts;
  appointments: Counts;
  held: Counts;
}
export const emptyOutcome = (): AdOutcome => ({ spend: 0, leads: zeroCounts(), submissions: zeroCounts(), won: zeroCounts(), lost: zeroCounts(), appointments: zeroCounts(), held: zeroCounts() });

/** Spend split by lead share: army, veteran, unattributed (the unknown leads' share, or everything when the ad has no leads). */
export function splitSpend(spend: number, leads: Counts): { army: number; veteran: number; unattributed: number } {
  const total = sumCounts(leads);
  if (!(spend > 0)) return { army: 0, veteran: 0, unattributed: 0 };
  if (total <= 0) return { army: 0, veteran: 0, unattributed: spend };
  const army = (spend * leads.army) / total;
  const veteran = (spend * leads.veteran) / total;
  // The remainder, not a third division, so the three parts add up to the spend exactly.
  return { army, veteran, unattributed: spend - army - veteran };
}

/** The figures for one side (or the total). */
export interface SideFigures {
  spend: number;
  leads: number;
  submissions: number;
  won: number;
  lost: number;
  /** Revenue = won x the side's enrollment value (the total sums both sides; unknown wons add nothing). */
  revenue: number;
}
export const zeroSide = (): SideFigures => ({ spend: 0, leads: 0, submissions: 0, won: 0, lost: 0, revenue: 0 });

export interface SplitTotals {
  army: SideFigures;
  veteran: SideFigures;
  /** The unknown leads' share: spend they took, and their counts (no revenue). */
  unattributed: SideFigures;
  /** Everything: army + veteran + unattributed. */
  total: SideFigures;
  /** Ads in the sum that had spend and no lead at all (their spend is unattributed). */
  zeroLeadAds: number;
  /** The part of the unattributed spend that belongs to ads with spend and no GHL lead; the rest of it (unattributed.spend - noLeadSpend) is the unknown-type leads' share (decision #110). */
  noLeadSpend: number;
  /** Ads summed. */
  ads: number;
}
export const emptySplit = (): SplitTotals => ({ army: zeroSide(), veteran: zeroSide(), unattributed: zeroSide(), total: zeroSide(), zeroLeadAds: 0, noLeadSpend: 0, ads: 0 });

/** The unknown-type leads' share of the unattributed spend (never negative). */
export const unknownTypeSpend = (s: SplitTotals): number => Math.max(0, s.unattributed.spend - s.noLeadSpend);

/** One ad's split. `value` = dollars earned per won by lead type. */
export function splitAd(ad: AdOutcome, value: Record<Side, number>): SplitTotals {
  const s = splitSpend(ad.spend, ad.leads);
  const side = (k: Side): SideFigures => ({ spend: s[k], leads: ad.leads[k], submissions: ad.submissions[k], won: ad.won[k], lost: ad.lost[k], revenue: ad.won[k] * value[k] });
  const army = side("army");
  const veteran = side("veteran");
  const unattributed: SideFigures = { spend: s.unattributed, leads: ad.leads.unknown, submissions: ad.submissions.unknown, won: ad.won.unknown, lost: ad.lost.unknown, revenue: 0 };
  const total: SideFigures = { spend: ad.spend, leads: sumCounts(ad.leads), submissions: sumCounts(ad.submissions), won: sumCounts(ad.won), lost: sumCounts(ad.lost), revenue: army.revenue + veteran.revenue };
  const noLeads = ad.spend > 0 && sumCounts(ad.leads) === 0;
  return { army, veteran, unattributed, total, zeroLeadAds: noLeads ? 1 : 0, noLeadSpend: noLeads ? ad.spend : 0, ads: 1 };
}

function addCounts(a: Counts, b: Counts): void {
  a.army += b.army;
  a.veteran += b.veteran;
  a.unknown += b.unknown;
}

/** a += b for every count (spend too), returns a. */
export function addOutcome(a: AdOutcome, b: AdOutcome): AdOutcome {
  a.spend += b.spend;
  addCounts(a.leads, b.leads);
  addCounts(a.submissions, b.submissions);
  addCounts(a.won, b.won);
  addCounts(a.lost, b.lost);
  addCounts(a.appointments, b.appointments);
  addCounts(a.held, b.held);
  return a;
}

/**
 * One ad account's split (decision #111). `ads` are the account's ads (spend and their id-attributed outcomes); `extras` are outcomes that belong to the account but to no particular ad: contacts known only to an ad set or campaign, and leads placed on the account by source, form or tag (no spend of their own). The spend of ads with no GHL lead stays unattributed (noLeadSpend); the rest of the account's spend is divided by the type shares of ALL the account's leads, ads and extras together; the unknown-type share is unattributed too. Counts are plain sums, revenue = won x value. The All accounts card is the sum of the account splits, so parts still add up.
 */
export function accountSplit(ads: Iterable<AdOutcome>, extras: Iterable<AdOutcome>, value: Record<Side, number>): SplitTotals {
  const s = emptySplit();
  const all = emptyOutcome();
  for (const ad of ads) {
    s.ads += 1;
    if (ad.spend > 0 && sumCounts(ad.leads) === 0) {
      s.zeroLeadAds += 1;
      s.noLeadSpend += ad.spend;
    }
    addOutcome(all, ad);
  }
  for (const x of extras) addOutcome(all, { ...x, spend: 0 });
  const attributable = Math.max(0, all.spend - s.noLeadSpend);
  const sp = splitSpend(attributable, all.leads);
  const side = (k: Side, spend: number): SideFigures => ({ spend, leads: all.leads[k], submissions: all.submissions[k], won: all.won[k], lost: all.lost[k], revenue: all.won[k] * value[k] });
  s.army = side("army", sp.army);
  s.veteran = side("veteran", sp.veteran);
  // Clamp: with no unknown-type lead the residue of attributable minus the two sides can be a negative zero, which would print as "-0.00".
  s.unattributed = { spend: Math.max(0, s.noLeadSpend + sp.unattributed), leads: all.leads.unknown, submissions: all.submissions.unknown, won: all.won.unknown, lost: all.lost.unknown, revenue: 0 };
  s.total = { spend: all.spend, leads: sumCounts(all.leads), submissions: sumCounts(all.submissions), won: sumCounts(all.won), lost: sumCounts(all.lost), revenue: s.army.revenue + s.veteran.revenue };
  return s;
}

function addSide(a: SideFigures, b: SideFigures): void {
  a.spend += b.spend;
  a.leads += b.leads;
  a.submissions += b.submissions;
  a.won += b.won;
  a.lost += b.lost;
  a.revenue += b.revenue;
}

/** a += b (every part), returns a. Roll-ups are plain sums, so parts add up to the whole. */
export function addSplit(a: SplitTotals, b: SplitTotals): SplitTotals {
  addSide(a.army, b.army);
  addSide(a.veteran, b.veteran);
  addSide(a.unattributed, b.unattributed);
  addSide(a.total, b.total);
  a.zeroLeadAds += b.zeroLeadAds;
  a.noLeadSpend += b.noLeadSpend;
  a.ads += b.ads;
  return a;
}

/** Sum of many splits (a new object). */
export function sumSplits(list: Iterable<SplitTotals>): SplitTotals {
  const out = emptySplit();
  for (const s of list) addSplit(out, s);
  return out;
}

export interface SideMetrics {
  /** Spend / leads; null without spend or leads. */
  cpl: number | null;
  cps: number | null;
  cpw: number | null;
  /** Revenue / spend; null without spend. */
  roas: number | null;
}
const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);
export function metricsOf(f: SideFigures): SideMetrics {
  return { cpl: f.spend > 0 ? div(f.spend, f.leads) : null, cps: f.spend > 0 ? div(f.spend, f.submissions) : null, cpw: f.spend > 0 ? div(f.spend, f.won) : null, roas: f.spend > 0 ? f.revenue / f.spend : null };
}

/** The difference between two splits, part by part, as |a - b| per figure (for the reconcile check). */
export function splitDiffs(a: SplitTotals, b: SplitTotals, label: string, tolerance = 0.01): string[] {
  const out: string[] = [];
  for (const part of ["army", "veteran", "unattributed", "total"] as const) {
    for (const k of ["spend", "leads", "submissions", "won", "lost", "revenue"] as const) {
      const x = a[part][k];
      const y = b[part][k];
      const tol = k === "spend" || k === "revenue" ? tolerance : 0;
      if (Math.abs(x - y) > tol) out.push(`${label}: ${part} ${k} ${x.toFixed(2)} vs ${y.toFixed(2)}`);
    }
  }
  if (Math.abs(a.noLeadSpend - b.noLeadSpend) > tolerance) out.push(`${label}: no-lead spend ${a.noLeadSpend.toFixed(2)} vs ${b.noLeadSpend.toFixed(2)}`);
  return out;
}

// ---- funder windows ----------------------------------------------------------------------------------

/** True when a day (YYYY-MM-DD) is on or after the funder's first day. */
export function inFunderWindow(dayKey: string, sinceKey: string): boolean {
  return dayKey >= sinceKey;
}

export interface MonthWindow {
  /** "YYYY-MM" */
  key: string;
  /** "Jul 2026" */
  label: string;
  /** First day counted (inclusive, YYYY-MM-DD): the funder's first day for the first month, else the 1st. */
  since: string;
  /** Last day counted (inclusive, YYYY-MM-DD): the month's last day, or `untilKey` for the current month. */
  until: string;
  /** True when the window is not a whole calendar month (the first month, or the month in progress). */
  partial: boolean;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad2 = (n: number) => String(n).padStart(2, "0");
/** Days in a month (UTC arithmetic on the calendar only; no timezone involved). */
export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Calendar months from the funder's first day to `untilKey` (both inclusive,
 * YYYY-MM-DD). The first window starts on the funder's day, the last ends on
 * `untilKey`; every other window is a whole month. Empty when until < since.
 */
export function monthWindows(sinceKey: string, untilKey: string): MonthWindow[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sinceKey) || !/^\d{4}-\d{2}-\d{2}$/.test(untilKey) || untilKey < sinceKey) return [];
  const out: MonthWindow[] = [];
  let y = Number(sinceKey.slice(0, 4));
  let m = Number(sinceKey.slice(5, 7));
  for (let guard = 0; guard < 600; guard++) {
    const key = `${y}-${pad2(m)}`;
    const first = `${key}-01`;
    const last = `${key}-${pad2(daysInMonth(y, m))}`;
    const since = first < sinceKey ? sinceKey : first;
    const until = last > untilKey ? untilKey : last;
    out.push({ key, label: `${MONTHS[m - 1]} ${y}`, since, until, partial: since !== first || until !== last });
    if (last >= untilKey) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** The window for one month key ("YYYY-MM") clipped to the funder's first day and to `untilKey`; null when the month is wholly before the funder or after today. */
export function monthWindow(monthKey: string, sinceKey: string, untilKey: string): MonthWindow | null {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return null;
  return monthWindows(sinceKey, untilKey).find((w) => w.key === monthKey) ?? null;
}
