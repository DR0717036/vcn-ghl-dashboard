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
import { resolveRange, type RangeKey } from "@/lib/dates";
import { defaultSemester, semesters } from "@/lib/mapping-config";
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
import { byAdData } from "@/lib/marketing/byAd";
import { ngtData, splitCards } from "@/lib/marketing/outcomes";
import { splitDiffs, sumSplits } from "@/lib/marketing/split";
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
  /** The Army vs Veteran split cards (decision #108): the account cards must add up to the All accounts card in every part, the All card plus the contacts outside the cards must equal the funnel, the All card's spend must equal the ad-level spend, and the NGT month for the range must equal the All card. */
  split: {
    accounts: SplitCardCheck[];
    all: SplitCardCheck;
    outside: { leads: number; submissions: number; won: number };
    ngt: { months: number; spend: number; vetSpend: number; vetWon: number; monthSpend: number | null };
  };
  diffs: string[];
}

export interface SplitCardCheck {
  masked: string;
  label: string;
  spend: number;
  armySpend: number;
  vetSpend: number;
  unattrSpend: number;
  leads: number;
  submissions: number;
  won: number;
  lost: number;
  revenue: number;
}

function marketingCheck(range: DateRange, subsTotal: number | null): MarketingCheck {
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
  // The By ad table: every contact lands in exactly one row per grouping, so each grouping adds up to the funnel.
  const ba = byAdData(range);
  const byAd = {} as MarketingCheck["byAd"];
  for (const v of ["ad", "adset", "campaign"] as const) {
    const rows = ba.views[v];
    const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
    byAd[v] = { rows: rows.length, leads: sum((r) => r.leads), submissions: sum((r) => r.submissions), won: sum((r) => r.won), spend: sum((r) => r.spend ?? 0) };
    if (byAd[v].leads !== g.all.leads) diffs.push(`By ad (${v}): rows' leads ${byAd[v].leads} do not add up to the funnel's ${g.all.leads}`);
    if (byAd[v].submissions !== g.all.submissions) diffs.push(`By ad (${v}): rows' submissions ${byAd[v].submissions} do not add up to the funnel's ${g.all.submissions}`);
    if (byAd[v].won !== g.all.enrollments) diffs.push(`By ad (${v}): rows' wons ${byAd[v].won} do not add up to the funnel's ${g.all.enrollments}`);
  }
  if (ba.totals.leads !== g.all.leads || ba.totals.submissions !== g.all.submissions || ba.totals.won !== g.all.enrollments) diffs.push(`By ad totals (${ba.totals.leads} / ${ba.totals.submissions} / ${ba.totals.won}) differ from the funnel (${g.all.leads} / ${g.all.submissions} / ${g.all.enrollments})`);
  // The split cards (decision #108): parts add up to the whole, the whole plus the outside contacts equals the funnel, spend equals the ad-level spend.
  const sc = splitCards(range);
  const card = (c: (typeof sc)["all"]): SplitCardCheck => ({ masked: c.masked, label: c.label, spend: c.split.total.spend, armySpend: c.split.army.spend, vetSpend: c.split.veteran.spend, unattrSpend: c.split.unattributed.spend, leads: c.split.total.leads, submissions: c.split.total.submissions, won: c.split.total.won, lost: c.split.total.lost, revenue: c.split.total.revenue });
  diffs.push(...splitDiffs(sumSplits(sc.accounts.map((c) => c.split)), sc.all.split, "split cards: accounts summed vs All accounts"));
  for (const part of ["army", "veteran", "unattributed"] as const) if (Math.abs(sc.all.split[part].spend - sc.accounts.reduce((s, c) => s + c.split[part].spend, 0)) > 0.01) diffs.push(`split cards: ${part} spend does not add up across accounts`);
  if (Math.abs(sc.all.split.army.spend + sc.all.split.veteran.spend + sc.all.split.unattributed.spend - sc.all.split.total.spend) > 0.01) diffs.push(`split cards: Army + Veteran + unattributed spend ${(sc.all.split.army.spend + sc.all.split.veteran.spend + sc.all.split.unattributed.spend).toFixed(2)} differs from the total ${sc.all.split.total.spend.toFixed(2)}`);
  if (sc.all.split.total.leads + sc.outside.leads !== g.all.leads) diffs.push(`split cards' leads ${sc.all.split.total.leads} plus outside ${sc.outside.leads} differ from the funnel's ${g.all.leads}`);
  if (sc.all.split.total.submissions + sc.outside.submissions !== g.all.submissions) diffs.push(`split cards' submissions ${sc.all.split.total.submissions} plus outside ${sc.outside.submissions} differ from the funnel's ${g.all.submissions}`);
  if (sc.all.split.total.won + sc.outside.won !== g.all.enrollments) diffs.push(`split cards' wons ${sc.all.split.total.won} plus outside ${sc.outside.won} differ from the funnel's ${g.all.enrollments}`);
  if (Math.abs(sc.all.split.total.spend - byAd.ad.spend) > 0.05) diffs.push(`split cards' spend ${sc.all.split.total.spend.toFixed(2)} differs from the ad-level spend ${byAd.ad.spend.toFixed(2)}`);
  if (sc.all.split.total.revenue !== sc.all.split.army.won * sc.value.army + sc.all.split.veteran.won * sc.value.veteran) diffs.push(`split cards: revenue ${sc.all.split.total.revenue} is not won x value`);
  // The NGT months: their sum is the headline, and the month matching a whole-month or month-to-date range equals the All accounts card.
  const ngt = ngtData(new Date());
  const monthSum = ngt.months.reduce((s, m) => s + m.split.total.spend, 0);
  if (Math.abs(monthSum - ngt.total.total.spend) > 0.05) diffs.push(`NGT months' spend ${monthSum.toFixed(2)} differs from the NGT total ${ngt.total.total.spend.toFixed(2)}`);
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
    split: { accounts: sc.accounts.map(card), all: card(sc.all), outside: { leads: sc.outside.leads, submissions: sc.outside.submissions, won: sc.outside.won }, ngt: { months: ngt.months.length, spend: ngt.total.total.spend, vetSpend: ngt.total.veteran.spend, vetWon: ngt.total.veteran.won, monthSpend: ngtMonth ? ngtMonth.split.total.spend : null } },
    diffs,
  };
}

export interface ReconcileReport {
  range: ReconcileRange;
  label: string;
  /** Last successful core sync (ISO), so a report can be tied to the data it saw. */
  asOf: string | null;
  rows: ReconcileRow[];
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
  const sel = defaultSemester();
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
  const marketing = marketingCheck(range, subs.value);
  void NO_GROUP;
  return { range: key, label: range.label, asOf: coverage().lastCoreSyncOkAt ?? null, rows, won, teamPace, marketing, allMatch: rows.every((r) => r.diffs.length === 0) && won.every((w) => w.diffs.length === 0) && (teamPace?.diffs.length ?? 0) === 0 && marketing.diffs.length === 0 };
}
