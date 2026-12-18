// Reconciliation between the admin Program Submissions table and the rep
// dashboard (owner request 2026-11-25). For one date range it takes, per
// rep on the roster, the admin row exactly as SubmissionsCard renders it
// (computeSubmissions + computeCommission) and every figure the rep's own
// pages render for the same range (My submissions; for this month also My
// overview, My pace, and the weekly bounty standing), and lists every
// difference. Served by /api/admin/reconcile and asserted by
// tests/reconcile.test.mjs, which fails when any figure differs. Reads the
// cache only; nothing here touches GHL.

import { computeBountyBoard, standingOf } from "@/lib/bounties";
import { computeCommission } from "@/lib/commission";
import { getDb } from "@/lib/db";
import { resolveRange, type RangeKey } from "@/lib/dates";
import { semesterChoice, semesters } from "@/lib/mapping-config";
import { computeMilestoneByKey } from "@/lib/milestones";
import { claimedStageSummary, semesterExclusions } from "@/lib/semesters";
import { semesterWonStageIds, wonListFor } from "@/lib/wonCards";
import { submissionLedger } from "@/lib/submissions";
import { computeRepOverview } from "@/lib/me/overview";
import { computeRepPace } from "@/lib/me/pace";
import { computeMySubmissions, repWonIn } from "@/lib/me/submissions";
import { coverage } from "@/lib/metrics";
import { activeReps } from "@/lib/reps";
import { computeSubmissions } from "@/lib/submissions";
import { computeTeamPace, type PacePeriod } from "@/lib/teamPace";
import { computeWonCard, semesterWonStage, type WonCardResult } from "@/lib/wonCards";
import { computeCurrentPrograms, computeHeadline, wonOpps } from "@/lib/wonRow";
import { computeStatusCards } from "@/lib/appointments";
import { groupsFor, NO_GROUP } from "@/lib/marketing/data";
import { businessConfig } from "@/lib/marketing/business";
import { marketingConfig } from "@/lib/marketing/config";
import { adTable, cohortByAd, fatigueByAd, hierarchy, ngtData, splitCards, trailingOutcomes, unknownTypeSpend } from "@/lib/marketing/outcomes";
import { splitDiffs, sumSplits } from "@/lib/marketing/split";
import type { AdTableRow } from "@/lib/marketing/tableRows";
import { nyDayKey } from "@/lib/dates";
import { kpiNewLeads } from "@/lib/metrics";
import type { Rep } from "@/lib/reps";
import type { DateRange } from "@/lib/dates";
import type { Semester } from "@/lib/mapping-config";

export const RECONCILE_RANGES = ["today", "this_week", "this_month", "last_month"] as const satisfies readonly RangeKey[];
export type ReconcileRange = (typeof RECONCILE_RANGES)[number];

export interface SideFigures {
  /** Combined submissions (CA 101 + IAU App, every semester). */
  combined: number | null;
  /** CA 101 submitted. */
  army: number | null;
  /** IAU App Submitted, every semester. */
  veteran: number | null;
  /** Est. commission on the events inside the range (null = no plan). */
  commission: number | null;
}

export interface ReconcileRow {
  userId: string;
  name: string;
  /** The admin Program Submissions row for the rep, plus the rank among the roster by Combined and the month-to-date figures the table also shows. */
  admin: SideFigures & { rank: number; submissionsMtd: number; commissionMtd: number | null };
  /** What the rep's own pages show for the same range; `sources` names every figure that was compared. */
  rep: SideFigures & { sources: Record<string, number | null> };
  /** Human-readable differences; empty when every figure agrees. */
  diffs: string[];
}

/** One admin Enrolled / Won card against the Won Opportunities section and the rep cards (owner request 2026-12-07). */
export interface WonCheck {
  key: string;
  title: string;
  card: { count: number; value: number };
  /** The Won Opportunities section's figure for the same wons in Became Won During Period mode: the Army CA pipeline total, or the Current Programs row of the semester's stage (null when that stage is not a current program). */
  wonSection: { count: number; value: number; source: string } | null;
  /** Each roster rep: the card's per-owner line and the rep's own Enrolled / Won card for the same program and semester. */
  reps: { userId: string; name: string; card: number; repPage: number }[];
  /** Wons owned by nobody or by users off the rep roster; with the rep pages they add up to the card. */
  offRoster: number;
  diffs: string[];
}

/** The admin Team pace card against the Program Submissions table and its own bars (owner request 2026-12-09). Computed for This Month and This Week. */
export interface TeamPaceCheck {
  /** The card headline (month to date) and the table's Team total for This Month. */
  mtd: number | null;
  tableTotal: number | null;
  /** The card's team quota and the sum of the table's Monthly quota cells. */
  quota: number;
  quotaSum: number;
  reps: { userId: string; name: string; card: number; table: number; quotaCard: number; quotaTable: number }[];
  /** The bar for the period in progress in the matching series (the week bar for This Week, the month bar for This Month) against the table total for the range; from/to is its drilldown query. */
  bar: { view: string; label: string; count: number | null; table: number | null; from: string; to: string } | null;
  /** Bars whose Army + Veteran split or per-user counts do not add up to the bar. */
  barsChecked: number;
  diffs: string[];
}

/** The Marketing page (Meta ads) against the dashboard's own GHL counts for the range: the campaign rows plus "No campaign" must add up to the New Leads card, the Appointments Booked card, the Program Submissions team total and the Became Won During Period count. Spend is checked against Meta's own account-level total. */
export interface MarketingCheck {
  leads: { page: number; dashboard: number | null };
  appointments: { page: number; dashboard: number | null };
  submissions: { page: number; dashboard: number | null };
  enrollments: { page: number; dashboard: number | null };
  /** Spend by campaign row summed (mapped plus unmapped) and Meta's account-level spend for the same days; a small gap is normal (Meta rounds each level separately). */
  spend: { campaigns: number; accounts: number };
  groups: { key: string; label: string; spend: number; leads: number; appointments: number; submissions: number; enrollments: number }[];
  mapped: { spend: number; leads: number; appointments: number; submissions: number; enrollments: number };
  /** The Meta side by ad account (page): campaign-level spend summed per account, Meta's own account-level spend, Meta leads. */
  accounts: { masked: string; label: string; campaign: string | null; spend: number; accountSpend: number; metaLeads: number }[];
  /** Unmapped campaigns sitting in an account that has a default campaign (must be 0). */
  unmappedInConnected: number;
  /** The "By ad" table: in every grouping the rows' leads, submissions and wons add up to the funnel's totals. */
  byAd: Record<"ad" | "adset" | "campaign", { rows: number; leads: number; submissions: number; won: number; spend: number }>;
  /** The per-ad tables (decision #110): one computation feeds them all, so every table must agree with the unified rows on the same ad; `agree` counts the rows checked. */
  adTables: {
    ads: number;
    active: number;
    enrollments: number;
    cohort: number;
    fatigue: number;
    /** Fatigue rows whose ad is in the unified rows (the rest had spend only in the window, outside a short range). */
    fatigueCompared: number;
    agree: number;
    unknownWons: number;
    trackingGaps: number;
    flagged: number;
    best: number;
    /** Decision #116: one threshold set for every account; a provisional cost per won is capped at the revenue per won minus the rep commission. */
    thresholds: { cps: number | null; cpsSource: string; cpwVeteran: number | null; cpwArmy: number | null; capped: { veteran: boolean; army: boolean }; caps: { veteran: number; army: number } };
    /** Ads with a budget shown, and how many carry the owner marker (every ad row with a budget must name its owner). */
    budgets: { rows: number; owned: number };
    rows: { id: string; leads: number; army: number; veteran: number; unknown: number; submissions: number; won: number; metaLeads: number | null; spend: number | null; cpwTrailing: number | null; ngtEarnings: number | null }[];
  };
  /** The Army vs Veteran split cards (decision #108): the account cards must add up to the All accounts card in every part, the All card plus the contacts outside the cards must equal the funnel, the All card's spend must equal the ad-level spend, and the NGT month for the range must equal the All card. */
  split: {
    accounts: SplitCardCheck[];
    all: SplitCardCheck;
    outside: { leads: number; submissions: number; won: number };
    /** Leads without a usable Meta id by the rule that placed them (none = Unplaced). */
    placement: { page: number; source: number; tag: number; none: number };
    ngt: { months: number; spend: number; vetSpend: number; vetWon: number; monthSpend: number | null; earnings: number | null; earningsRoas: number | null; vetFromArmyAds: { ads: number; leads: number; submissions: number; won: number } };
    /** Median days from lead created to won (All accounts card). */
    daysToWon: { army: number | null; veteran: number | null; all: number | null };
  };
  diffs: string[];
}

export interface SplitCardCheck {
  /** Decision #116: spend assigned to no-id leads by the tracking-gap rule, spend shared by lead count (the fallback), the trailing window's spend and wons, the funder's earnings. */
  gapSpend: number;
  fallbackSpend: number;
  trailingSpend: number;
  trailingWon: number;
  ngtEarned: number | null;
  masked: string;
  label: string;
  spend: number;
  armySpend: number;
  vetSpend: number;
  unattrSpend: number;
  noLeadSpend: number;
  unknownTypeSpend: number;
  attributedAd: number;
  attributedCoarse: number;
  placed: number;
  leads: number;
  submissions: number;
  won: number;
  lost: number;
  revenue: number;
}

function marketingCheck(range: DateRange, subsTotal: number | null, now: Date = new Date()): MarketingCheck {
  const g = groupsFor(range.start, range.end);
  const diffs: string[] = [];
  const leadsCard = kpiNewLeads(range).value;
  const booked = computeStatusCards(range).booked.split.total;
  const wonCount = computeHeadline(wonOpps("period", range), "period", range).total.count;
  const cmp = (what: string, page: number, dashboard: number | null) => {
    if (dashboard !== null && page !== dashboard) diffs.push(`${what}: Marketing page ${page} · dashboard ${dashboard}`);
  };
  cmp("leads created", g.all.leads, leadsCard);
  cmp("appointments booked", g.all.appointments, booked);
  cmp("submissions", g.all.submissions, subsTotal);
  cmp("enrollments (won in period)", g.all.enrollments, wonCount);
  // The rows add up to the totals the page shows (exclusive groups).
  const sum = (f: (r: (typeof g.rows)[number]) => number) => g.rows.reduce((s, r) => s + f(r), 0);
  if (sum((r) => r.ghl.leads) !== g.all.leads) diffs.push(`campaign rows' leads (${sum((r) => r.ghl.leads)}) do not add up to the total (${g.all.leads})`);
  if (sum((r) => r.ghl.submissions) !== g.all.submissions) diffs.push(`campaign rows' submissions (${sum((r) => r.ghl.submissions)}) do not add up to the total (${g.all.submissions})`);
  if (sum((r) => r.ghl.enrollments) !== g.all.enrollments) diffs.push(`campaign rows' enrollments (${sum((r) => r.ghl.enrollments)}) do not add up to the total (${g.all.enrollments})`);
  const mappedSubs = g.rows.filter((r) => r.mapped).reduce((s, r) => s + r.ghl.submissions, 0);
  if (mappedSubs !== g.mapped.ghl.submissions) diffs.push(`mapped submissions ${g.mapped.ghl.submissions} differ from the mapped rows' sum ${mappedSubs}`);
  if (Math.abs(g.all.spend - g.accountSpend) > Math.max(1, g.accountSpend * 0.01)) diffs.push(`campaign-level spend ${g.all.spend.toFixed(2)} differs from Meta's account-level spend ${g.accountSpend.toFixed(2)} by more than 1%`);
  // The page rows: each account's campaigns add up to Meta's account-level figure, and the pages add up to all campaign spend and Meta leads.
  const pageSpend = g.accounts.reduce((s, a) => s + a.meta.spend, 0);
  const pageLeads = g.accounts.reduce((s, a) => s + a.meta.leads, 0);
  if (Math.abs(pageSpend - g.all.spend) > 0.01) diffs.push(`page rows' spend ${pageSpend.toFixed(2)} does not add up to campaign spend ${g.all.spend.toFixed(2)}`);
  if (pageLeads !== g.all.metaLeads) diffs.push(`page rows' Meta leads ${pageLeads} do not add up to the campaigns' ${g.all.metaLeads}`);
  for (const a of g.accounts) if (Math.abs(a.meta.spend - a.accountSpend) > Math.max(1, a.accountSpend * 0.01)) diffs.push(`${a.label}: its campaigns' spend ${a.meta.spend.toFixed(2)} differs from Meta's account-level spend ${a.accountSpend.toFixed(2)} by more than 1%`);
  if (g.unmappedInConnected > 0) diffs.push(`${g.unmappedInConnected} unmapped campaign(s) in an ad account that has a default campaign`);
  // The per-ad tables (decision #110): one computation feeds By ad, Active ads, Enrollments by ad, Funnel per ad, Cohort and Fatigue, so the same ad must carry the same leads, type split, submissions and wons in every one, and every By ad grouping adds up to the funnel.
  const h = hierarchy();
  const cfg = marketingConfig();
  const biz = businessConfig();
  const table = adTable(range, now, cfg, biz, h);
  const byAd = {} as MarketingCheck["byAd"];
  for (const v of ["ad", "adset", "campaign"] as const) {
    const rows = table.views[v];
    const s2 = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
    byAd[v] = { rows: rows.length, leads: s2((r) => r.leads), submissions: s2((r) => r.submissions), won: s2((r) => r.won), spend: s2((r) => r.spend ?? 0) };
    if (byAd[v].leads !== g.all.leads) diffs.push(`By ad (${v}): rows' leads ${byAd[v].leads} do not add up to the funnel's ${g.all.leads}`);
    if (byAd[v].submissions !== g.all.submissions) diffs.push(`By ad (${v}): rows' submissions ${byAd[v].submissions} do not add up to the funnel's ${g.all.submissions}`);
    if (byAd[v].won !== g.all.enrollments) diffs.push(`By ad (${v}): rows' wons ${byAd[v].won} do not add up to the funnel's ${g.all.enrollments}`);
    if (s2((r) => r.army + r.veteran + r.unknown) !== byAd[v].leads) diffs.push(`By ad (${v}): Army + Veteran + unknown leads do not add up to the rows' leads`);
    if (s2((r) => r.wonArmy + r.wonVeteran + r.wonUnknown) !== byAd[v].won) diffs.push(`By ad (${v}): Army + Veteran + unknown wons do not add up to the rows' wons`);
  }
  if (table.totals.leads !== g.all.leads || table.totals.submissions !== g.all.submissions || table.totals.won !== g.all.enrollments) diffs.push(`By ad totals (${table.totals.leads} / ${table.totals.submissions} / ${table.totals.won}) differ from the funnel (${g.all.leads} / ${g.all.submissions} / ${g.all.enrollments})`);
  const byId = new Map(table.rows.map((r) => [r.id as string, r]));
  const same = (a: AdTableRow, b: AdTableRow) => a.leads === b.leads && a.army === b.army && a.veteran === b.veteran && a.unknown === b.unknown && a.submissions === b.submissions && a.won === b.won && a.wonArmy === b.wonArmy && a.wonVeteran === b.wonVeteran && a.wonUnknown === b.wonUnknown && (a.spend ?? -1) === (b.spend ?? -1) && (a.metaLeads ?? -1) === (b.metaLeads ?? -1);
  let agree = 0;
  const cohort = cohortByAd(range, now, table, cfg, biz, h);
  const fatigue = fatigueByAd(range, now, table, cfg, biz, h);
  // The fatigue window (the last days of the range) can hold ads with spend and no lead or spend inside a shorter range (Today, This Week): those rows are compared only when the ad is in the unified rows.
  const fatigueCompared = fatigue.rows.filter((r) => byId.has(r.id as string));
  const otherTables: [string, AdTableRow[]][] = [["Active ads", table.active], ["Enrollments by ad", table.enrollments], ["By ad", table.views.ad.filter((r) => r.level === "ad" && r.known)], ["Cohort", cohort.rows], ["Fatigue", fatigueCompared]];
  for (const [name, rows] of otherTables) {
    for (const r of rows) {
      const base = byId.get(r.id as string);
      if (!base) {
        diffs.push(`${name}: ad ${r.id} is not in the unified rows`);
        continue;
      }
      if (!same(base, r)) diffs.push(`${name}: ad ${r.name} (${r.id}) shows ${r.leads} leads (${r.army}/${r.veteran}/${r.unknown}), ${r.submissions} subs, ${r.won} won; the unified row has ${base.leads} (${base.army}/${base.veteran}/${base.unknown}), ${base.submissions}, ${base.won}`);
      else agree += 1;
    }
  }
  if (table.active.some((r) => r.status !== "ACTIVE")) diffs.push("Active ads: a row Meta does not report ACTIVE");
  if (table.enrollments.some((r) => r.won === 0)) diffs.push("Enrollments by ad: a row with no won");
  for (const r of table.active) {
    if (r.trackingGap && (r.flagged || r.best)) diffs.push(`Active ads: ${r.name} has a tracking gap but carries a verdict (flagged ${r.flagged}, best ${r.best})`);
    if (r.best && r.vsCpwTarget !== "under") diffs.push(`Active ads: ${r.name} is badged best but its trailing cost per won is not at or under the threshold for its majority type`);
  }
  // Decision #116: the best badges follow the trailing cost per won order; confidence reads the trailing window; the thresholds are one set, a provisional cost per won never above its cap.
  const bestRows = table.active.filter((r) => r.best).sort((a, b) => (a.best ?? 0) - (b.best ?? 0));
  for (let i = 1; i < bestRows.length; i++) if ((bestRows[i].cpwTrailing ?? Infinity) < (bestRows[i - 1].cpwTrailing ?? Infinity) - 0.005) diffs.push(`Active ads: best #${bestRows[i].best} (${bestRows[i].name}) is cheaper per trailing won than best #${bestRows[i - 1].best}`);
  for (const r of table.rows) {
    const subs = r.trailingSubmissions ?? r.submissions;
    const won = r.trailingWon ?? r.won;
    if (r.confidence !== ((subs < biz.thresholds.confidence.minSubmissions || won < biz.thresholds.confidence.minWon) ? "low" : "ok")) diffs.push(`${r.name}: confidence badge does not follow the trailing rule`);
    if (r.trailingSpend !== null && r.trailingSpend !== undefined && (r.trailingWon ?? 0) > 0 && Math.abs((r.cpwTrailing ?? 0) - r.trailingSpend / (r.trailingWon ?? 1)) > 0.01) diffs.push(`${r.name}: trailing cost per won is not trailing spend / trailing won`);
    if (r.level === "ad" && r.budget && !r.budgetOwner) diffs.push(`${r.name}: a budget is shown with no owner marked`);
    if (biz.funder.earnsPerWon.veteran !== null && r.ngtEarnings !== null && r.ngtEarnings !== undefined && Math.abs(r.ngtEarnings - r.wonVeteran * biz.funder.earnsPerWon.veteran) > 0.01) diffs.push(`${r.name}: NGT earned is not Veteran won x earnings per won`);
  }
  const th = table.thresholds;
  for (const [k, cap] of [["cpwVeteran", th.caps.veteran], ["cpwArmy", th.caps.army]] as const) {
    const t = th[k];
    if (t.source === "provisional" && t.value !== null && t.value > cap + 0.005) diffs.push(`thresholds: provisional ${k} ${t.value} is above its cap ${cap}`);
    if (t.source === "provisional" && t.capped && t.value !== cap) diffs.push(`thresholds: ${k} is marked capped but is not at the cap`);
  }
  if (Math.abs(th.caps.veteran - (biz.enrollmentValue.veteran - biz.economics.repCommissionPerWon)) > 0.005 || Math.abs(th.caps.army - (biz.enrollmentValue.army - biz.economics.repCommissionPerWon)) > 0.005) diffs.push("thresholds: the caps are not revenue per won minus the rep commission");
  if (cohort.totals.leads !== table.rows.filter((r) => r.leads > 0).reduce((s, r) => s + r.leads, 0)) diffs.push(`Cohort: rows' leads ${cohort.totals.leads} differ from the ads with leads in the range`);
  for (const r of cohort.rows) if ((r.cohortSubmissions ?? 0) + 0 < 0 || (r.cohortWon ?? 0) < 0) diffs.push(`Cohort: ${r.name} has a negative count`);
  for (const r of cohort.rows) if ((r.cohortWonArmy ?? 0) + (r.cohortWonVeteran ?? 0) + (r.cohortWonUnknown ?? 0) !== (r.cohortWon ?? 0)) diffs.push(`Cohort: ${r.name}: won by type does not add up to won to date`);
  // The split cards (decision #108): parts add up to the whole, the whole plus the outside contacts equals the funnel, spend equals the ad-level spend; the unattributed share is the no-lead share plus the unknown-type share.
  const sc = splitCards(range, cfg, biz, h, now);
  const card = (c: (typeof sc)["all"]): SplitCardCheck => ({ gapSpend: c.split.gapSpend, fallbackSpend: c.split.fallbackSpend, trailingSpend: c.trailing.split.total.spend, trailingWon: c.trailing.split.total.won, ngtEarned: c.ngt.earnings, masked: c.masked, label: c.label, spend: c.split.total.spend, armySpend: c.split.army.spend, vetSpend: c.split.veteran.spend, unattrSpend: c.split.unattributed.spend, noLeadSpend: c.split.noLeadSpend, unknownTypeSpend: unknownTypeSpend(c.split), leads: c.split.total.leads, submissions: c.split.total.submissions, won: c.split.total.won, lost: c.split.total.lost, revenue: c.split.total.revenue, attributedAd: c.attributed.adLevel, attributedCoarse: c.attributed.coarse, placed: c.attributed.placed });
  // Placement (decision #111): every card's leads are ad-level + coarse + placed; the placed leads across the cards equal the leads the rules placed; the rules' counts plus the ad-id leads equal every lead in the range; the Unplaced row is the "none" count.
  for (const c of [...sc.accounts, sc.all]) if (c.attributed.adLevel + c.attributed.coarse + c.attributed.placed !== c.split.total.leads) diffs.push(`${c.label}: attributed ${c.attributed.adLevel} + ${c.attributed.coarse} + ${c.attributed.placed} differ from the card's ${c.split.total.leads} leads`);
  const pc = sc.placement;
  if (pc.page + pc.source + pc.tag !== sc.all.attributed.placed) diffs.push(`placement: rules placed ${pc.page + pc.source + pc.tag} leads but the cards carry ${sc.all.attributed.placed} placed leads`);
  if (pc.none !== sc.outside.leads) diffs.push(`placement: ${pc.none} leads unplaced by the rules but the Unplaced row shows ${sc.outside.leads}`);
  if (sc.all.attributed.adLevel + sc.all.attributed.coarse + pc.page + pc.source + pc.tag + pc.none !== g.all.leads) diffs.push(`placement: ad-id leads ${sc.all.attributed.adLevel + sc.all.attributed.coarse} plus placement counts ${pc.page + pc.source + pc.tag + pc.none} differ from the funnel's ${g.all.leads} leads`);
  diffs.push(...splitDiffs(sumSplits(sc.accounts.map((c) => c.split)), sc.all.split, "split cards: accounts summed vs All accounts"));
  for (const part of ["army", "veteran", "unattributed"] as const) if (Math.abs(sc.all.split[part].spend - sc.accounts.reduce((s, c) => s + c.split[part].spend, 0)) > 0.01) diffs.push(`split cards: ${part} spend does not add up across accounts`);
  if (Math.abs(sc.all.split.army.spend + sc.all.split.veteran.spend + sc.all.split.unattributed.spend - sc.all.split.total.spend) > 0.01) diffs.push(`split cards: Army + Veteran + unattributed spend ${(sc.all.split.army.spend + sc.all.split.veteran.spend + sc.all.split.unattributed.spend).toFixed(2)} differs from the total ${sc.all.split.total.spend.toFixed(2)}`);
  if (sc.all.split.noLeadSpend > sc.all.split.unattributed.spend + 0.01) diffs.push(`split cards: the no-lead spend ${sc.all.split.noLeadSpend.toFixed(2)} exceeds the unattributed spend ${sc.all.split.unattributed.spend.toFixed(2)}`);
  if (Math.abs(sc.all.split.noLeadSpend + unknownTypeSpend(sc.all.split) - sc.all.split.unattributed.spend) > 0.01) diffs.push(`split cards: no-lead ${sc.all.split.noLeadSpend.toFixed(2)} + unknown-type ${unknownTypeSpend(sc.all.split).toFixed(2)} differ from unattributed ${sc.all.split.unattributed.spend.toFixed(2)}`);
  if (sc.all.split.total.leads + sc.outside.leads !== g.all.leads) diffs.push(`split cards' leads ${sc.all.split.total.leads} plus outside ${sc.outside.leads} differ from the funnel's ${g.all.leads}`);
  if (sc.all.split.total.submissions + sc.outside.submissions !== g.all.submissions) diffs.push(`split cards' submissions ${sc.all.split.total.submissions} plus outside ${sc.outside.submissions} differ from the funnel's ${g.all.submissions}`);
  if (sc.all.split.total.won + sc.outside.won !== g.all.enrollments) diffs.push(`split cards' wons ${sc.all.split.total.won} plus outside ${sc.outside.won} differ from the funnel's ${g.all.enrollments}`);
  if (Math.abs(sc.all.split.total.spend - byAd.ad.spend) > 0.05) diffs.push(`split cards' spend ${sc.all.split.total.spend.toFixed(2)} differs from the ad-level spend ${byAd.ad.spend.toFixed(2)}`);
  if (sc.all.split.total.revenue !== sc.all.split.army.won * sc.value.army + sc.all.split.veteran.won * sc.value.veteran) diffs.push(`split cards: revenue ${sc.all.split.total.revenue} is not won x value`);
  // Decision #116: the spend rule's parts. Gap spend and fallback spend are each part of the attributed spend (never above it); the cards' gap spend sums to the All card; the trailing figures sum too; NGT earned is Veteran won x earnings per won; the no-lead spend covers every ad with spend and no lead (Meta or GHL).
  for (const c of [...sc.accounts, sc.all]) {
    const attributed = c.split.army.spend + c.split.veteran.spend + c.split.unattributed.spend - c.split.noLeadSpend;
    if (c.split.gapSpend > attributed + 0.01) diffs.push(`${c.label}: tracking-gap spend ${c.split.gapSpend.toFixed(2)} exceeds the attributed spend ${attributed.toFixed(2)}`);
    if (c.split.fallbackSpend > attributed + 0.01) diffs.push(`${c.label}: fallback spend ${c.split.fallbackSpend.toFixed(2)} exceeds the attributed spend ${attributed.toFixed(2)}`);
    if (c.split.gapSpend > 0 && c.split.fallbackSpend > 0) diffs.push(`${c.label}: both the tracking-gap rule and the fallback were used`);
    if (c.split.gapSpend > 0 && c.attributed.coarse + c.attributed.placed === 0) diffs.push(`${c.label}: tracking-gap spend assigned but the card has no no-id leads`);
    if (sc.earnsPerWon !== null && (c.ngt.earnings === null || Math.abs(c.ngt.earnings - c.split.veteran.won * sc.earnsPerWon) > 0.01)) diffs.push(`${c.label}: NGT earned ${c.ngt.earnings} is not Veteran won ${c.split.veteran.won} x ${sc.earnsPerWon}`);
    if (c.ngt.earnings !== null && c.split.total.spend > 0 && Math.abs((c.ngt.roas ?? 0) - c.ngt.earnings / c.split.total.spend) > 0.0001) diffs.push(`${c.label}: NGT ROAS is not earned / spend`);
    if (c.trailing.split.total.won > 0 && Math.abs((c.trailing.metrics.total.cpw ?? 0) - c.trailing.split.total.spend / c.trailing.split.total.won) > 0.01) diffs.push(`${c.label}: trailing cost per won is not trailing spend / trailing won`);
  }
  if (Math.abs(sc.accounts.reduce((t, c) => t + c.split.gapSpend, 0) - sc.all.split.gapSpend) > 0.01) diffs.push("split cards: tracking-gap spend does not add up across accounts");
  if (Math.abs(sc.accounts.reduce((t, c) => t + c.trailing.split.total.spend, 0) - sc.all.trailing.split.total.spend) > 0.01) diffs.push("split cards: trailing spend does not add up across accounts");
  if (sc.accounts.reduce((t, c) => t + c.trailing.split.total.won, 0) !== sc.all.trailing.split.total.won) diffs.push("split cards: trailing wons do not add up across accounts");
  // The trailing window on the All card equals the trailing outcome set's own spend (one computation, decision #116); the ad rows (ads present in the range) carry a subset of it.
  const trailingSet = trailingOutcomes(now, h, cfg, biz);
  const trailingAdSpend = [...trailingSet.ads.values()].reduce((t, a) => t + a.spend, 0);
  if (Math.abs(sc.all.trailing.split.total.spend - trailingAdSpend) > 0.05) diffs.push(`All accounts trailing spend ${sc.all.trailing.split.total.spend.toFixed(2)} differs from the trailing window's ad spend ${trailingAdSpend.toFixed(2)}`);
  const rowsTrailing = table.rows.reduce((t, r) => t + (r.trailingSpend ?? 0), 0);
  if (rowsTrailing > sc.all.trailing.split.total.spend + 0.05) diffs.push(`the range's ad rows carry ${rowsTrailing.toFixed(2)} of trailing spend, more than the All accounts card's ${sc.all.trailing.split.total.spend.toFixed(2)}`);
  // Median days lead -> won: a figure whenever that type has a won on the cards, none otherwise.
  const dw = sc.daysToWon;
  if ((dw.army === null) !== (dw.sample.army === 0) || (dw.veteran === null) !== (dw.sample.veteran === 0)) diffs.push("days to won: a median without wons or wons without a median");
  if (dw.sample.army + dw.sample.veteran > dw.sample.all) diffs.push("days to won: the typed samples exceed the total");
  // Type coverage: Army + Veteran + unknown = every lead in the range, and the typing sources add up too.
  const cov = sc.coverage;
  if (cov.army + cov.veteran + cov.unknown !== cov.leads) diffs.push(`lead types ${cov.army} + ${cov.veteran} + ${cov.unknown} do not add up to the ${cov.leads} leads`);
  if (cov.byPipeline + cov.byTags + cov.untyped !== cov.leads) diffs.push(`type sources ${cov.byPipeline} + ${cov.byTags} + ${cov.untyped} do not add up to the ${cov.leads} leads`);
  // The NGT months: their sum is the headline, the month matching a whole-month or month-to-date range equals the All accounts card, and the funder's return is Veteran won x its earnings per won.
  const ngt = ngtData(now, cfg, biz, h);
  const monthSum = ngt.months.reduce((s, m) => s + m.split.total.spend, 0);
  if (Math.abs(monthSum - ngt.total.total.spend) > 0.05) diffs.push(`NGT months' spend ${monthSum.toFixed(2)} differs from the NGT total ${ngt.total.total.spend.toFixed(2)}`);
  if (ngt.earnsPerWon !== null && (ngt.earnings === null || Math.abs(ngt.earnings - ngt.total.veteran.won * ngt.earnsPerWon) > 0.01)) diffs.push(`NGT earnings ${ngt.earnings} are not Veteran won ${ngt.total.veteran.won} x ${ngt.earnsPerWon}`);
  if (ngt.earnings !== null && ngt.total.total.spend > 0 && Math.abs((ngt.earningsRoas ?? 0) - ngt.earnings / ngt.total.total.spend) > 0.0001) diffs.push("NGT ROAS is not earnings / spend funded");
  const monthEarn = ngt.months.reduce((s, m) => s + (m.earnings ?? 0), 0);
  if (ngt.earnings !== null && Math.abs(monthEarn - ngt.earnings) > 0.01) diffs.push(`NGT months' earnings ${monthEarn.toFixed(2)} differ from the total ${ngt.earnings.toFixed(2)}`);
  const monthKey = nyDayKey(range.start).slice(0, 7);
  const ngtMonth = range.key === "this_month" || range.key === "last_month" ? (ngt.months.find((m) => m.key === monthKey) ?? null) : null;
  if (ngtMonth && !ngtMonth.partial && Math.abs(ngtMonth.split.total.spend - sc.all.split.total.spend) > 0.05) diffs.push(`NGT ${ngtMonth.label} spend ${ngtMonth.split.total.spend.toFixed(2)} differs from the All accounts card ${sc.all.split.total.spend.toFixed(2)}`);
  if (ngtMonth && !ngtMonth.partial && Math.abs(ngtMonth.split.veteran.spend - sc.all.split.veteran.spend) > 0.05) diffs.push(`NGT ${ngtMonth.label} Veteran spend ${ngtMonth.split.veteran.spend.toFixed(2)} differs from the All accounts card ${sc.all.split.veteran.spend.toFixed(2)}`);
  if (ngtMonth && ngtMonth.partial && ngtMonth.since === `${monthKey}-01` && Math.abs(ngtMonth.split.total.spend - sc.all.split.total.spend) > 0.05) diffs.push(`NGT ${ngtMonth.label} (to date) spend ${ngtMonth.split.total.spend.toFixed(2)} differs from the All accounts card ${sc.all.split.total.spend.toFixed(2)}`);
  return {
    leads: { page: g.all.leads, dashboard: leadsCard },
    appointments: { page: g.all.appointments, dashboard: booked },
    submissions: { page: g.all.submissions, dashboard: subsTotal },
    enrollments: { page: g.all.enrollments, dashboard: wonCount },
    spend: { campaigns: g.all.spend, accounts: g.accountSpend },
    groups: g.rows.map((r) => ({ key: r.key, label: r.label, spend: r.meta.spend, leads: r.ghl.leads, appointments: r.ghl.appointments, submissions: r.ghl.submissions, enrollments: r.ghl.enrollments })),
    mapped: { spend: g.mapped.meta.spend, leads: g.mapped.ghl.leads, appointments: g.mapped.ghl.appointments, submissions: g.mapped.ghl.submissions, enrollments: g.mapped.ghl.enrollments },
    accounts: g.accounts.map((a) => ({ masked: a.masked, label: a.label, campaign: a.groupKey, spend: a.meta.spend, accountSpend: a.accountSpend, metaLeads: a.meta.leads })),
    unmappedInConnected: g.unmappedInConnected,
    byAd,
    adTables: {
      ads: table.rows.length,
      active: table.active.length,
      enrollments: table.enrollments.length,
      cohort: cohort.rows.length,
      fatigue: fatigue.rows.length,
      fatigueCompared: fatigueCompared.length,
      agree,
      unknownWons: table.unknownWons.length,
      trackingGaps: table.rows.filter((r) => r.trackingGap).length,
      flagged: table.active.filter((r) => r.flagged).length,
      best: table.active.filter((r) => r.best).length,
      thresholds: { cps: th.cps.value, cpsSource: th.cps.source, cpwVeteran: th.cpwVeteran.value, cpwArmy: th.cpwArmy.value, capped: { veteran: Boolean(th.cpwVeteran.capped), army: Boolean(th.cpwArmy.capped) }, caps: th.caps },
      budgets: { rows: table.rows.filter((r) => r.level === "ad" && r.budget).length, owned: table.rows.filter((r) => r.level === "ad" && r.budget && r.budgetOwner).length },
      rows: table.rows.map((r) => ({ id: r.id as string, leads: r.leads, army: r.army, veteran: r.veteran, unknown: r.unknown, submissions: r.submissions, won: r.won, metaLeads: r.metaLeads, spend: r.spend, cpwTrailing: r.cpwTrailing ?? null, ngtEarnings: r.ngtEarnings ?? null })),
    },
    split: { accounts: sc.accounts.map(card), all: card(sc.all), outside: { leads: sc.outside.leads, submissions: sc.outside.submissions, won: sc.outside.won }, placement: sc.placement, ngt: { months: ngt.months.length, spend: ngt.total.total.spend, vetSpend: ngt.total.veteran.spend, vetWon: ngt.total.veteran.won, monthSpend: ngtMonth ? ngtMonth.split.total.spend : null, earnings: ngt.earnings, earningsRoas: ngt.earningsRoas, vetFromArmyAds: ngt.vetFromArmyAds }, daysToWon: { army: dw.army, veteran: dw.veteran, all: dw.all } },
    diffs,
  };
}

/** One semester's IAU App Submitted and Accepted figures: the admin table / card, the rep page, and the shared ledger, per rep (decision #117). */
export interface SemesterCheck {
  key: string;
  label: string;
  /** What the page shows by default for this semester: "submissions", "outcomes", "both" or null (neither). */
  defaultFor: "submissions" | "outcomes" | "both" | null;
  /** The admin Program Submissions IAU column total for this semester. */
  adminSubmitted: number | null;
  /** The admin IAU App Accepted card for this semester. */
  adminAccepted: number | null;
  /** The shared ledger's count of this semester's submissions (every owner). */
  ledgerSubmitted: number;
  reps: { userId: string; name: string; adminSubmitted: number; repSubmitted: number | null; ledgerSubmitted: number; adminAccepted: number; repAccepted: number | null }[];
  /** Contacts this semester's counts leave out because their most recent stage change put them in another semester of the group. */
  excludedContacts: number;
  diffs: string[];
}

/** The "Claimed NGT Won <semester>" rule (decision #118) over the whole history, independent of the range. */
export interface ClaimedCheck {
  stages: { stageId: string; stageName: string; semesterKey: string | null; groupKey: string | null; inStage: number; statusWon: number; open: number; /** Attributed to the stage by the rule: first won here, or won elsewhere outside the semester and sitting here now. */ wonHere: number; wonThenMovedHere: number; /** How many of the status-won opportunities in the stage the semester's all-time Enrolled / Won list holds (expected: every one, once). */ inSemesterList: number | null }[];
  semesters: { key: string; label: string; allTime: number; inEnrolledWon: number; inClaimed: number }[];
  /** Opportunity ids that appear in more than one semester's Enrolled / Won list (expected none). */
  duplicates: string[];
  /** Open opportunities sitting in a Claimed stage: not won, so not counted; listed for the owner. */
  openInClaimed: { name: string | null; stageName: string; opportunityId: string }[];
  diffs: string[];
}

export interface ReconcileReport {
  range: ReconcileRange;
  label: string;
  /** Last successful core sync (ISO), so a report can be tied to the data it saw. */
  asOf: string | null;
  rows: ReconcileRow[];
  claimed: ClaimedCheck;
  /** The semester defaults in force at the time of the report (config/ghl-mapping.json semesters.defaults). */
  semesterDefaults: { submissions: string; outcomes: string; through: string | null; mixed: boolean };
  /** One check per configured semester: admin table = rep page = ledger for its submissions, admin card = rep page for its accepted. */
  semesters: SemesterCheck[];
  /** The Enrolled / Won · Army card and one check per configured semester's Enrolled / Won card. */
  won: WonCheck[];
  /** This Month and This Week only; null for the other ranges. */
  teamPace: TeamPaceCheck | null;
  /** The Marketing page against the dashboard's own counts (every range). */
  marketing: MarketingCheck;
  allMatch: boolean;
}

function teamPaceCheck(key: ReconcileRange, now: Date, commission: ReturnType<typeof computeCommission>, tableTotal: number | null, rows: { userId: string | null; total: number }[], roster: Rep[]): TeamPaceCheck {
  const pace = computeTeamPace(now, commission);
  const diffs: string[] = [];
  const isMonth = key === "this_month";
  const monthRows = isMonth ? rows : computeSubmissions(resolveRange("this_month", now), "all").rows;
  const reps = roster.map((rep) => {
    const card = pace.reps.find((r) => r.userId === rep.userId);
    const table = monthRows.find((r) => r.userId === rep.userId)?.total ?? 0;
    const c = commission.reps[rep.userId];
    const out = { userId: rep.userId, name: rep.name, card: card?.mtd ?? 0, table, quotaCard: card?.quota ?? 0, quotaTable: c?.monthlyQuota ?? 0 };
    if (!card) diffs.push(`${rep.name}: no bar on the card`);
    if (out.card !== out.table) diffs.push(`${rep.name}: card bar ${out.card} · table ${out.table}`);
    if (out.quotaCard !== out.quotaTable) diffs.push(`${rep.name}: card quota ${out.quotaCard} · table quota ${out.quotaTable}`);
    return out;
  });
  const quotaSum = reps.reduce((s, r) => s + r.quotaTable, 0);
  if (pace.quota !== quotaSum) diffs.push(`team quota ${pace.quota} · sum of the table's quotas ${quotaSum}`);
  const monthTotal = isMonth ? tableTotal : (computeSubmissions(resolveRange("this_month", now), "all").value ?? null);
  if (pace.mtd !== monthTotal) diffs.push(`month to date ${show(pace.mtd)} · table Team total ${show(monthTotal)}`);
  if (pace.mtd !== null && pace.army + pace.veteran !== pace.mtd) diffs.push(`Army ${pace.army} + Veteran ${pace.veteran} ≠ month to date ${pace.mtd}`);
  const repSum = reps.reduce((s, r) => s + r.card, 0) + pace.others;
  if (pace.mtd !== null && repSum !== pace.mtd) diffs.push(`rep bars ${repSum - pace.others} + non-reps ${pace.others} = ${repSum} · month to date ${pace.mtd}`);
  // Every bar: the split and the per-user counts add up to the bar.
  let barsChecked = 0;
  for (const v of pace.views) {
    for (const p of v.periods) {
      if (p.combined === null) continue;
      barsChecked += 1;
      if (p.army + p.veteran !== p.combined) diffs.push(`${v.title} · ${p.label}: Army ${p.army} + Veteran ${p.veteran} ≠ ${p.combined}`);
      const byRep = p.byRep.reduce((s, r) => s + r.count, 0);
      if (byRep !== p.combined) diffs.push(`${v.title} · ${p.label}: per-user counts ${byRep} ≠ ${p.combined}`);
    }
  }
  // The bar for the period in progress equals the table total for the same range (This Week: the last week bar; This Month: the last month bar and the year-over-year month bar).
  const view = pace.views.find((v) => v.key === (isMonth ? "mom" : "wow"));
  const cur: PacePeriod | undefined = view?.periods[view.periods.length - 1];
  const bar = cur ? { view: view!.title, label: cur.label, count: cur.combined, table: tableTotal, from: cur.from, to: cur.to } : null;
  if (!cur) diffs.push("no bar for the period in progress");
  else if (cur.combined !== tableTotal) diffs.push(`${view!.title} · ${cur.label}: bar ${show(cur.combined)} · table Team total ${show(tableTotal)}`);
  if (isMonth) {
    const yoy = pace.views.find((v) => v.key === "yoy")?.periods[1];
    if (yoy && yoy.combined !== tableTotal) diffs.push(`Year over year · ${yoy.label}: bar ${show(yoy.combined)} · table Team total ${show(tableTotal)}`);
  }
  return { mtd: pace.mtd, tableTotal: monthTotal, quota: pace.quota, quotaSum, reps, bar, barsChecked, diffs };
}

function wonChecks(range: DateRange, roster: Rep[]): WonCheck[] {
  const opps = wonOpps("period", range);
  const headline = computeHeadline(opps, "period", range);
  const programs = computeCurrentPrograms(opps, "period");
  const check = (card: WonCardResult, wonSection: WonCheck["wonSection"], program: "army" | "veteran", semester: Semester | null): WonCheck => {
    const diffs: string[] = [];
    if (wonSection && (wonSection.count !== card.count || Math.round(wonSection.value) !== Math.round(card.value))) {
      diffs.push(`Won section (${wonSection.source}) ${wonSection.count} / ${Math.round(wonSection.value)} · card ${card.count} / ${Math.round(card.value)}`);
    }
    const reps = roster.map((rep) => {
      const repPage = repWonIn(rep, range, program, semester).length;
      const line = card.reps.find((r) => r.userId === rep.userId)?.count ?? 0;
      if (line !== repPage) diffs.push(`${rep.name}: card line ${line} · rep page ${repPage}`);
      return { userId: rep.userId, name: rep.name, card: line, repPage };
    });
    const offRoster = card.reps.filter((r) => !r.onRoster).reduce((s, r) => s + r.count, 0);
    const sum = reps.reduce((s, r) => s + r.repPage, 0) + offRoster;
    if (sum !== card.count) diffs.push(`rep pages ${sum - offRoster} + off-roster ${offRoster} = ${sum} · card ${card.count}`);
    return { key: card.key, title: card.title, card: { count: card.count, value: card.value }, wonSection, reps, offRoster, diffs };
  };
  const armyPipelines = headline.byPipeline.filter((p) => p.kind === "army");
  const out: WonCheck[] = [
    check(computeWonCard(range, "army", null), { count: armyPipelines.reduce((s, p) => s + p.totals.count, 0), value: armyPipelines.reduce((s, p) => s + p.totals.value, 0), source: "Army CA pipeline" }, "army", null),
  ];
  for (const s of semesters()) {
    const stage = semesterWonStage(s);
    const row = stage ? programs.stages.find((x) => x.stageId === stage.stageId) : undefined;
    out.push(check(computeWonCard(range, "veteran", s), row ? { count: row.totals.count, value: row.totals.value, source: `Current Programs "${row.label}"` } : null, "veteran", s));
  }
  return out;
}

const sumOrNull = (vals: (number | null)[]): number | null => (vals.every((v) => v === null) ? null : vals.reduce<number>((s, v) => s + (v ?? 0), 0));
const show = (v: number | null) => (v === null ? "—" : String(v));

export function reconcile(key: ReconcileRange, now: Date = new Date()): ReconcileReport {
  const range = resolveRange(key, now);
  const choice = semesterChoice(null, now);
  const sel = choice.submissions;
  // The admin side: the same calls the admin page makes for its Program Submissions table.
  const subs = computeSubmissions(range, sel);
  const commission = computeCommission(range, now);
  const roster = activeReps(range);
  const rosterIds = new Set(roster.map((r) => r.userId));
  const rankOf = (userId: string): number => {
    const rows = subs.rows.filter((r) => r.userId && rosterIds.has(r.userId));
    const mine = rows.find((r) => r.userId === userId);
    return mine ? 1 + rows.filter((r) => r.total > mine.total).length : 0;
  };
  const isMonth = key === "this_month";
  const isWeek = key === "this_week";
  const board = isWeek ? computeBountyBoard(now) : null;

  const rows: ReconcileRow[] = roster.map((rep) => {
    const row = subs.rows.find((r) => r.userId === rep.userId);
    const c = commission.reps[rep.userId];
    const unavailable = subs.value === null;
    const admin = {
      combined: unavailable ? null : (row?.total ?? 0),
      army: unavailable ? null : (row?.ca101 ?? 0),
      veteran: unavailable ? null : (row?.iauAll ?? 0),
      commission: c?.commission.amount ?? null,
      rank: rankOf(rep.userId),
      submissionsMtd: c?.submissionsMtd ?? 0,
      commissionMtd: c?.commissionMtd.amount ?? null,
    };

    // The rep side: the same calls /me makes, once per semester so every IAU card is covered.
    const bySem = semesters().map((s) => ({ s, ms: computeMySubmissions(rep, range, s) }));
    const first = bySem.find((x) => x.s.key === sel.key)?.ms ?? bySem[0].ms;
    const combined = first.combined.total;
    const army = first.army.ca101.achieved;
    const veteran = bySem.every((x) => x.ms.veteran.submitted.achieved === null) ? null : bySem.reduce((s, x) => s + (x.ms.veteran.submitted.achieved ?? 0), 0);
    // The line under Combined submissions (the admin cell, same call), and the six cards plus the other-stage wons, which must add up to it.
    const repCommission = first.commission.amount;
    const cardSum = sumOrNull([
      first.army.ca101.commission?.amount ?? null,
      first.army.won.commission?.amount ?? null,
      ...bySem.map((x) => x.ms.veteran.submitted.commission?.amount ?? null),
      ...bySem.map((x) => x.ms.veteran.won.commission?.amount ?? null),
    ]);
    const cardsPlusOther = cardSum === null ? (first.commission.otherWon.count > 0 ? first.commission.otherWon.amount : null) : cardSum + first.commission.otherWon.amount;
    const sources: Record<string, number | null> = {
      "My submissions · Combined submissions": combined,
      "My submissions · Army CA 101 card": army,
      "My submissions · IAU App cards, every semester": veteran,
      "My submissions · est. commission line": repCommission,
      "My submissions · cards + other-stage wons": cardsPlusOther,
    };
    const diffs: string[] = [];
    const cmp = (what: string, a: number | null, b: number | null) => {
      if (a !== b) diffs.push(`${what}: admin ${show(a)} · rep ${show(b)}`);
    };
    cmp("combined", admin.combined, combined);
    cmp("army (CA 101)", admin.army, army);
    cmp("veteran (IAU App, every semester)", admin.veteran, veteran);
    cmp("commission (selected range)", admin.commission, repCommission);
    cmp("commission cards add up", admin.commission === null ? null : admin.commission, admin.commission === null ? null : (cardsPlusOther ?? 0));

    if (isMonth) {
      const ov = computeRepOverview(rep, now);
      const pace = computeRepPace(rep, now);
      sources["My overview · Army tile"] = ov.momentum.split.army;
      sources["My overview · Veteran tile"] = ov.momentum.split.veteran;
      sources["My overview · Next milestone count"] = ov.milestone.mtd;
      sources["My overview · rank"] = ov.rank.rank;
      sources["My overview · rank submissions"] = ov.rank.mtd;
      sources["My overview · commission this month"] = ov.commission.amount;
      sources["My pace · month to date"] = pace.mtd;
      sources["My pace · commission this month"] = pace.commissionMtd.amount;
      cmp("My overview Army tile", admin.army, ov.momentum.split.army);
      cmp("My overview Veteran tile", admin.veteran, ov.momentum.split.veteran);
      cmp("My overview Next milestone count", admin.combined, ov.milestone.mtd);
      cmp("My overview rank", admin.rank, ov.rank.rank);
      cmp("My overview rank submissions", admin.combined, ov.rank.mtd);
      cmp("My overview commission this month", admin.commissionMtd, ov.commission.amount);
      cmp("My pace month to date", admin.combined, pace.mtd);
      cmp("My pace commission this month", admin.commissionMtd, pace.commissionMtd.amount);
      cmp("table month-to-date vs selected range", admin.submissionsMtd, admin.combined);
    }
    if (isWeek && board?.weekly) {
      const st = standingOf(board.weekly.standings, rep.userId);
      sources["My overview · weekly bounty count"] = st?.count ?? null;
      cmp("weekly bounty count", admin.combined, st?.count ?? null);
    }
    return { userId: rep.userId, name: rep.name, admin, rep: { combined, army, veteran, commission: repCommission, sources }, diffs };
  });

  const won = wonChecks(range, roster);
  const teamPace = isMonth || isWeek ? teamPaceCheck(key, now, commission, subs.value, subs.rows, roster) : null;
  const marketing = marketingCheck(range, subs.value, now);
  const semesterChecks = semesterCheck(range, roster, choice);
  const claimed = claimedCheck(now);
  void NO_GROUP;
  const semesterDefaults = { submissions: choice.defaults.submissions.key, outcomes: choice.defaults.outcomes.key, through: choice.defaults.through, mixed: choice.defaults.mixed };
  return {
    range: key,
    label: range.label,
    asOf: coverage().lastCoreSyncOkAt ?? null,
    rows,
    claimed,
    semesterDefaults,
    semesters: semesterChecks,
    won,
    teamPace,
    marketing,
    allMatch: rows.every((r) => r.diffs.length === 0) && won.every((w) => w.diffs.length === 0) && (teamPace?.diffs.length ?? 0) === 0 && marketing.diffs.length === 0 && semesterChecks.every((c) => c.diffs.length === 0) && claimed.diffs.length === 0,
  };
}

/**
 * Decision #118: a won recorded in a "Claimed NGT Won <semester>" stage is Enrolled / Won for that semester; a contact
 * won in Enrolled Won and then moved to Claimed counts once. Checked over the whole history: every status-won
 * opportunity in a Claimed stage with a configured semester sits in that semester's all-time Enrolled / Won list exactly
 * once, no opportunity is in two semesters' lists, the wons first recorded in a Claimed stage are the ones the list
 * holds under that stage, and open opportunities in a Claimed stage are never counted.
 */
function claimedCheck(now: Date): ClaimedCheck {
  const all = resolveRange("custom", now, { from: "2026-01-01", to: nyDayKey(now) });
  const diffs: string[] = [];
  const lists = semesters().map((s) => ({ s, list: wonListFor(all, "veteran", s), primary: semesterWonStageIds(s)[0] }));
  const seen = new Map<string, string[]>();
  for (const { s, list } of lists) for (const o of list) seen.set(o.id, [...(seen.get(o.id) ?? []), s.key]);
  const duplicates = [...seen.entries()].filter(([, ks]) => ks.length > 1).map(([id, ks]) => `${id} (${ks.join(", ")})`);
  if (duplicates.length > 0) diffs.push(`${duplicates.length} won opportunit${duplicates.length === 1 ? "y is" : "ies are"} in two semesters' Enrolled / Won lists: ${duplicates.slice(0, 5).join("; ")}`);
  const summary = claimedStageSummary();
  const stages = summary.map((c) => {
    const owner = c.semesterKey ? lists.find((l) => l.s.key === c.semesterKey) : undefined;
    let inSemesterList: number | null = null;
    if (owner) {
      const listIds = new Set(owner.list.map((o) => o.id));
      const wonIds = getDb().prepare("SELECT id FROM opportunities WHERE stage_id = ? AND missing_since IS NULL AND status = 'won'").all(c.stageId) as { id: string }[];
      inSemesterList = wonIds.filter((r) => listIds.has(r.id)).length;
      if (inSemesterList !== wonIds.length) diffs.push(`"${c.stageName}": ${wonIds.length} status-won in the stage · ${inSemesterList} in the ${owner.s.short} Enrolled / Won list (all time)`);
      const underStage = owner.list.filter((o) => o.stageId === c.stageId).length;
      if (underStage !== c.wonHere.length) diffs.push(`"${c.stageName}": ${c.wonHere.length} attributed to the stage · ${underStage} listed under it`);
      const openIds = new Set(c.openList.map((o) => o.opportunityId));
      const openCounted = owner.list.filter((o) => openIds.has(o.id)).length;
      if (openCounted > 0) diffs.push(`"${c.stageName}": ${openCounted} open opportunit${openCounted === 1 ? "y" : "ies"} counted as won`);
    }
    return { stageId: c.stageId, stageName: c.stageName, semesterKey: c.semesterKey, groupKey: c.groupKey, inStage: c.inStage, statusWon: c.statusWon, open: c.open, wonHere: c.wonHere.length, wonThenMovedHere: c.wonThenMovedHere, inSemesterList };
  });
  const semesterRows = lists.map(({ s, list, primary }) => ({ key: s.key, label: s.label, allTime: list.length, inEnrolledWon: list.filter((o) => o.stageId === primary).length, inClaimed: list.filter((o) => o.stageId !== primary).length }));
  const openInClaimed = summary.flatMap((c) => c.openList.map((o) => ({ name: o.name, stageName: c.stageName, opportunityId: o.opportunityId })));
  return { stages, semesters: semesterRows, duplicates, openInClaimed, diffs };
}

/**
 * Per semester (decision #117): the admin Program Submissions table's IAU column for that semester, each rep's page card for it, and
 * the shared ledger must agree, rep by rep and in total; the admin IAU App Accepted card and the rep page's Accepted card must agree too.
 */
function semesterCheck(range: DateRange, roster: Rep[], choice: ReturnType<typeof semesterChoice>): SemesterCheck[] {
  const ledger = submissionLedger(range.start, range.end);
  const exclusions = semesterExclusions();
  return semesters().map((s) => {
    const admin = computeSubmissions(range, s);
    const accepted = computeMilestoneByKey(s.acceptedKey, range);
    const unavailable = admin.value === null;
    const ledgerRows = ledger.filter((e) => e.key === s.submittedKey);
    const diffs: string[] = [];
    const reps = roster.map((rep) => {
      const row = admin.rows.find((r) => r.userId === rep.userId);
      const ms = computeMySubmissions(rep, range, s, s);
      const adminSubmitted = unavailable ? 0 : (row?.iau ?? 0);
      const repSubmitted = ms.veteran.submitted.achieved;
      const ledgerSubmitted = ledgerRows.filter((e) => e.userId === rep.userId).length;
      const adminAccepted = accepted?.reps.find((r) => r.userId === rep.userId)?.contacts ?? 0;
      const repAccepted = ms.veteran.accepted.achieved;
      if (!unavailable) {
        if (repSubmitted !== adminSubmitted) diffs.push(`${rep.name} · ${s.short} submitted: admin table ${adminSubmitted} · rep page ${show(repSubmitted)}`);
        if (ledgerSubmitted !== adminSubmitted) diffs.push(`${rep.name} · ${s.short} submitted: admin table ${adminSubmitted} · ledger ${ledgerSubmitted}`);
        if (repAccepted !== adminAccepted) diffs.push(`${rep.name} · ${s.short} accepted: admin card ${adminAccepted} · rep page ${show(repAccepted)}`);
      }
      return { userId: rep.userId, name: rep.name, adminSubmitted, repSubmitted, ledgerSubmitted, adminAccepted, repAccepted };
    });
    // The IAU column's total (reps plus everyone else) is the ledger's count for the semester.
    const adminSubmitted = unavailable ? null : admin.iau;
    if (adminSubmitted !== null && adminSubmitted !== ledgerRows.length) diffs.push(`${s.short} submitted total: admin table ${adminSubmitted} · ledger ${ledgerRows.length}`);
    const defaultFor = choice.defaults.submissions.key === s.key && choice.defaults.outcomes.key === s.key ? "both" : choice.defaults.submissions.key === s.key ? "submissions" : choice.defaults.outcomes.key === s.key ? "outcomes" : null;
    const excludedContacts = [...exclusions.values()].filter((e) => e.excluded.includes(s.key)).length;
    return { key: s.key, label: s.label, defaultFor, adminSubmitted, adminAccepted: accepted?.achieved ?? null, ledgerSubmitted: ledgerRows.length, reps, excludedContacts, diffs };
  });
}
