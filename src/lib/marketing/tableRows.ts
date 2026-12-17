// The one row shape every ad table on the Marketing page shares (owner
// request 2026-12-17; docs/DECISIONS.md #110): By ad, Active ads,
// Enrollments by ad, Funnel per ad, Cohort and Fatigue all render AdTableRow
// through src/app/marketing/AdTable.tsx, so the same ad shows the same leads,
// type split, submissions and wons everywhere (the reconcile check holds
// them to it). Pure types and small helpers only; no imports, no database.

export type RowLevel = "ad" | "adset" | "campaign" | "group";
export type Confidence = "low" | "ok";

export interface AdTableRow {
  /** Unique within a view: "ad:<id>", "adset:<id>", "campaign:<id>", "group:<key>". */
  key: string;
  level: RowLevel;
  /** False when the deciding Meta id is not in the cache (no name, no spend). */
  known: boolean;
  /** The Meta object's id (the ad id for ad rows); null for the tag/source fallback. */
  id: string | null;
  /** Display name; ads sharing a name carry "(…1234)" from their id. */
  name: string;
  adsetName: string | null;
  campaignName: string | null;
  /** The Facebook page (from the contact source or the ad account's label) or the account label. */
  page: string | null;
  pageFrom: "source" | "account" | null;
  accountLabel: string | null;
  accountMasked: string | null;
  status: string | null;
  /** First day the Meta object existed (YYYY-MM-DD, New York), from Meta's created time. */
  startDay: string | null;
  daysRunning: number | null;
  /** Budget text ("$50 / day", "$1,200 lifetime") of the level that owns it: the ad set, or the campaign when it holds the budget (CBO). An ad row shows its owner's budget, marked by `budgetOwner` (decision #116). */
  budget: string | null;
  budgetOwner?: "adset" | "campaign" | null;
  /** The Meta object's own spend for the window; null when the row is not a Meta object at this level. */
  spend: number | null;
  /** Meta's own lead results for the object; null when not a Meta object. */
  metaLeads: number | null;
  leads: number;
  army: number;
  veteran: number;
  unknown: number;
  /** GHL leads / Meta leads; null when Meta reports no lead. */
  matchRate: number | null;
  trackingGap: boolean;
  appointments: number;
  held: number;
  submissions: number;
  won: number;
  wonArmy: number;
  wonVeteran: number;
  wonUnknown: number;
  lost: number;
  cps: number | null;
  cpw: number | null;
  /** won x the enrollment value by type; null when the row has no spend of its own (no ROAS to show). */
  revenue: number | null;
  roas: number | null;
  confidence: Confidence;
  /** Rank 1–3 among active ads at or under the target cost per submission. */
  best: number | null;
  flagged: boolean;
  flagReason: string | null;
  /** Cost per submission against the target in force for the account: "under", "over", or null without a target or a cost. */
  vsTarget: "under" | "over" | null;
  thumbnail: string | null;
  /** Why the row has no spend of its own, or what it is. */
  note: string | null;
  // ---- cohort columns (leads created in the range → outcomes to date) ----
  cohortSubmissions?: number;
  cohortWon?: number;
  cohortWonArmy?: number;
  cohortWonVeteran?: number;
  cohortWonUnknown?: number;
  /** Trailing cost per won for the ad (spend / wons over the trailing window ending today): the headline cost per won (decision #116); `cpw` is the range's (wons landed in range). */
  cpwTrailing?: number | null;
  /** The trailing window's own figures behind cpwTrailing and the confidence badge; trailingSpend is null when the row is not a Meta object at its level. */
  trailingSpend?: number | null;
  trailingSubmissions?: number;
  trailingWon?: number;
  trailingWonArmy?: number;
  trailingWonVeteran?: number;
  /** The lead type most of the row's leads belong to (trailing window when it has leads there, else the range); null on a tie. */
  majorityType?: "army" | "veteran" | null;
  /** The cost-per-won threshold for the majority type, and the trailing cost per won against it ("best" needs "under"). */
  cpwTarget?: number | null;
  vsCpwTarget?: "under" | "over" | null;
  /** The funder's earnings from the row: Veteran won × its earnings per Veteran won (config); null when not configured or the row has no spend of its own. */
  ngtEarnings?: number | null;
  /** Submissions per $1,000 of spend; only for ads younger than the new-ad limit. */
  subsPerThousand?: number | null;
  maturing?: boolean;
  // ---- fatigue columns (last N days against the N before) ----
  spendWindow?: number;
  frequency?: number | null;
  ctr?: number | null;
  ctrPrior?: number | null;
  cpm?: number | null;
  cpsWindow?: number | null;
  cpsPrior?: number | null;
  fatigue?: boolean;
}

export function emptyRow(key: string, level: RowLevel, name: string): AdTableRow {
  return {
    key,
    level,
    known: false,
    id: null,
    name,
    adsetName: null,
    campaignName: null,
    page: null,
    pageFrom: null,
    accountLabel: null,
    accountMasked: null,
    status: null,
    startDay: null,
    daysRunning: null,
    budget: null,
    spend: null,
    metaLeads: null,
    leads: 0,
    army: 0,
    veteran: 0,
    unknown: 0,
    matchRate: null,
    trackingGap: false,
    appointments: 0,
    held: 0,
    submissions: 0,
    won: 0,
    wonArmy: 0,
    wonVeteran: 0,
    wonUnknown: 0,
    lost: 0,
    cps: null,
    cpw: null,
    revenue: null,
    roas: null,
    confidence: "low",
    best: null,
    flagged: false,
    flagReason: null,
    vsTarget: null,
    thumbnail: null,
    note: null,
  };
}

/** Sum the countable columns of many rows into one (for the "small tests" and the totals rows); spend sums rows that have their own. */
export function sumRows(rows: readonly AdTableRow[], key: string, name: string): AdTableRow {
  const out = emptyRow(key, "group", name);
  let spend = 0;
  let hasSpend = false;
  let metaLeads = 0;
  let hasMeta = false;
  let revenue = 0;
  let hasRevenue = false;
  let hasTrailing = false;
  let ngt: number | null = null;
  for (const r of rows) {
    if (r.spend !== null) {
      spend += r.spend;
      hasSpend = true;
    }
    if (r.metaLeads !== null) {
      metaLeads += r.metaLeads;
      hasMeta = true;
    }
    if (r.revenue !== null) {
      revenue += r.revenue;
      hasRevenue = true;
    }
    out.leads += r.leads;
    out.army += r.army;
    out.veteran += r.veteran;
    out.unknown += r.unknown;
    out.appointments += r.appointments;
    out.held += r.held;
    out.submissions += r.submissions;
    out.won += r.won;
    out.wonArmy += r.wonArmy;
    out.wonVeteran += r.wonVeteran;
    out.wonUnknown += r.wonUnknown;
    out.lost += r.lost;
    out.cohortSubmissions = (out.cohortSubmissions ?? 0) + (r.cohortSubmissions ?? 0);
    out.cohortWon = (out.cohortWon ?? 0) + (r.cohortWon ?? 0);
    out.cohortWonArmy = (out.cohortWonArmy ?? 0) + (r.cohortWonArmy ?? 0);
    out.cohortWonVeteran = (out.cohortWonVeteran ?? 0) + (r.cohortWonVeteran ?? 0);
    out.cohortWonUnknown = (out.cohortWonUnknown ?? 0) + (r.cohortWonUnknown ?? 0);
    out.spendWindow = (out.spendWindow ?? 0) + (r.spendWindow ?? 0);
    if (r.trailingSpend !== null && r.trailingSpend !== undefined) {
      out.trailingSpend = (out.trailingSpend ?? 0) + r.trailingSpend;
      hasTrailing = true;
    }
    out.trailingSubmissions = (out.trailingSubmissions ?? 0) + (r.trailingSubmissions ?? 0);
    out.trailingWon = (out.trailingWon ?? 0) + (r.trailingWon ?? 0);
    out.trailingWonArmy = (out.trailingWonArmy ?? 0) + (r.trailingWonArmy ?? 0);
    out.trailingWonVeteran = (out.trailingWonVeteran ?? 0) + (r.trailingWonVeteran ?? 0);
    if (r.ngtEarnings !== null && r.ngtEarnings !== undefined) {
      ngt = (ngt ?? 0) + r.ngtEarnings;
    }
  }
  out.cpwTrailing = hasTrailing && (out.trailingSpend ?? 0) > 0 && (out.trailingWon ?? 0) > 0 ? (out.trailingSpend as number) / (out.trailingWon as number) : null;
  if (!hasTrailing) out.trailingSpend = null;
  out.ngtEarnings = ngt;
  out.spend = hasSpend ? spend : null;
  out.metaLeads = hasMeta ? metaLeads : null;
  out.matchRate = hasMeta && metaLeads > 0 ? out.leads / metaLeads : null;
  out.cps = hasSpend && spend > 0 && out.submissions > 0 ? spend / out.submissions : null;
  out.cpw = hasSpend && spend > 0 && out.won > 0 ? spend / out.won : null;
  out.revenue = hasRevenue ? revenue : null;
  out.roas = hasRevenue && hasSpend && spend > 0 ? revenue / spend : null;
  // Confidence follows the trailing window when the rows carry one (decision #116), else the range.
  out.confidence = hasTrailing ? ((out.trailingSubmissions ?? 0) >= 10 && (out.trailingWon ?? 0) >= 5 ? "ok" : "low") : out.submissions >= 10 && out.won >= 5 ? "ok" : "low";
  out.known = true;
  return out;
}
