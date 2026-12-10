// "Team pace" for the admin Submissions section (owner request 2026-12-09):
// the rep My pace card (src/lib/me/pace.ts) scaled up to the whole team.
//   - Month to date: the team's combined submissions this calendar month
//     against the team quota (the sum of the roster reps' monthly quotas,
//     pro-rated for joiners and leavers exactly as the Program Submissions
//     table shows them), the even-pace mark, the projected month-end, what
//     is needed per working day, working days left, and one mini bar per
//     rep (each rep's own My pace figures).
//   - Comparison series: week over week (last 12 completed Monday-to-Sunday
//     weeks plus the week in progress), month over month (last 12 months
//     plus this month), year over year (this month vs the same days last
//     year, and year to date vs the same days last year), each bar split
//     Army (CA 101) / Veteran (IAU App), with a goal per period and a change
//     pill against the comparable prior period.
// Every count is the submission ledger (src/lib/submissions.ts
// submissionLedger), the one list every submissions figure reads, so the
// month-to-date headline equals the Program Submissions team total, the
// per-rep bars equal the table rows and the rep pages, and a bar's count
// equals the rows its drilldown lists. tests/reconcile.test.mjs checks this.
// Reads the cache only; nothing here touches GHL.

import { quotaStatus, type CommissionReport, type QuotaStatus } from "@/lib/commission";
import { addDays, addMonths, dayKeysBetween, fmtDay, fmtRangeShort, nyDate, nyDayKey, nyParts, parseNyDay, resolveRange, startOfDay, startOfMonth, startOfWeek, type DateRange } from "@/lib/dates";
import { goalFor } from "@/lib/goals";
import { monthPaceFor } from "@/lib/me/pace";
import { coverage } from "@/lib/metrics";
import { userNames } from "@/lib/milestones";
import { monthlyQuotaFor, repRoster, salesReps } from "@/lib/reps";
import { computeSubmissions, submissionLedger } from "@/lib/submissions";
import { HISTORY_START } from "@/lib/sync/core";
import { weeklyReportConfig, weekRange } from "@/lib/weeklyReport/config";

export interface TeamPaceRep {
  userId: string;
  name: string;
  /** Combined submissions this month (the Program Submissions row). */
  mtd: number;
  army: number;
  veteran: number;
  /** This month's quota, pro-rated for a joiner or leaver (the table's Monthly quota cell); 0 for a manager. */
  quota: number;
  quotaNote: string | null;
  /** A manager: no quota, no pace status; their submissions still count in the team total. */
  manager: boolean;
  pct: number | null;
  /** Where the rep would be at an even pace over their own working days this month (the mark on the mini bar). */
  expectedToday: number | null;
  onPace: boolean;
}

export interface PaceRepCount {
  userId: string | null;
  name: string;
  count: number;
}

/** One bar of a comparison series. */
export interface PacePeriod {
  key: string;
  /** "Nov 30 – Dec 6", "November 2026", "Dec 1 – Dec 9, 2025". */
  label: string;
  /** The axis label under the bar. */
  short: string;
  /** New York day keys, inclusive, for the drilldown query (?range=custom&from=&to=). */
  from: string;
  to: string;
  /** Instants (ISO), end exclusive; a period in progress ends now. */
  start: string;
  end: string;
  /** Combined submissions (null when the period predates the dashboard's history). */
  combined: number | null;
  army: number;
  veteran: number;
  /** The team goal for the whole period: the summed weekly goal (weeks) or the summed monthly quota (months, years); null when none applies. */
  goal: number | null;
  /** Year to date: the goal is shown in the tooltip only, not as a line, so the summed quota does not squash the bars. */
  goalOffChart?: boolean;
  /** The period is still in progress (period to date). */
  current: boolean;
  /** The period starts before milestone tracking began, so its count is partial. */
  partial: boolean;
  unavailableReason?: string;
  /** Submissions per credited user in the period, most first. */
  byRep: PaceRepCount[];
}

export interface PaceChange {
  /** "vs last week, same days" */
  label: string;
  value: number | null;
  prev: number | null;
  reason?: string;
}

export interface PaceView {
  key: "wow" | "mom" | "yoy";
  title: string;
  periods: PacePeriod[];
  /** Year over year: draw a gap after this bar index (the month pair, then the year-to-date pair). */
  breakAfter?: number;
  /** Draw the smooth trend line across the bar tops (time series only). */
  trend: boolean;
  changes: PaceChange[];
  goalLabel: string;
}

export interface TeamPaceData {
  monthLabel: string;
  monthShort: string;
  mtd: number | null;
  unavailableReason?: string;
  army: number;
  veteran: number;
  /** Submissions this month credited to users who are not on the rep roster (part of mtd, not of any rep bar). */
  others: number;
  /** Sum of the roster reps' pro-rated monthly quotas. */
  quota: number;
  quotaPct: number | null;
  quotaStatus: QuotaStatus;
  expectedToday: number | null;
  onPace: boolean;
  projected: number | null;
  neededPerDay: number | null;
  workingDaysTotal: number;
  workingDaysElapsed: number;
  workingDaysRemaining: number;
  reps: TeamPaceRep[];
  views: PaceView[];
  notes: string[];
}

const WEEKS_BACK = 12;
const MONTHS_BACK = 12;

const monthLongFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "long", year: "numeric" });
const monthShortFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short" });
const yy = (d: Date) => `'${String(nyParts(d).y).slice(2)}`;

/** The reps' monthly quotas for a calendar month (the quotas in force on its last day, pro-rated for joiners and leavers, managers excluded), exactly as src/lib/commission.ts computes them. */
export function teamQuotaFor(monthStart: Date, monthEnd: Date): number {
  let total = 0;
  for (const rep of salesReps) total += monthlyQuotaFor(rep, monthStart, monthEnd).quota;
  return total;
}

function countPeriod(args: { key: string; label: string; short: string; start: Date; fullEnd: Date; now: Date; goal: number | null; firstCoreSyncAt: string | null; names: Map<string, string> }): PacePeriod {
  const { key, label, short, start, fullEnd, now, goal, firstCoreSyncAt, names } = args;
  const current = fullEnd.getTime() > now.getTime();
  const end = current ? now : fullEnd;
  const base: PacePeriod = {
    key,
    label,
    short,
    from: nyDayKey(start),
    to: nyDayKey(new Date(fullEnd.getTime() - 1)),
    start: start.toISOString(),
    end: end.toISOString(),
    combined: null,
    army: 0,
    veteran: 0,
    goal,
    current,
    partial: false,
    byRep: [],
  };
  if (!firstCoreSyncAt) return { ...base, unavailableReason: "Milestone tracking has not started yet (no completed sync)." };
  if (nyDayKey(new Date(end.getTime() - 1)) < HISTORY_START.slice(0, 10)) return { ...base, unavailableReason: `Before the dashboard's history window (${fmtDay(new Date(HISTORY_START))}): no submissions are known for this period.` };
  const ledger = submissionLedger(start, end);
  const byUser = new Map<string | null, number>();
  for (const x of ledger) byUser.set(x.userId, (byUser.get(x.userId) ?? 0) + 1);
  const byRep: PaceRepCount[] = [...byUser.entries()]
    .map(([userId, count]) => ({ userId, name: userId === null ? "Unassigned" : (salesReps.find((r) => r.userId === userId)?.name ?? names.get(userId) ?? userId), count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return {
    ...base,
    combined: ledger.length,
    army: ledger.filter((x) => x.program === "army").length,
    veteran: ledger.filter((x) => x.program === "veteran").length,
    partial: start.toISOString() < firstCoreSyncAt,
    byRep,
  };
}

/** The comparable prior period's count, or null with a reason when it predates full tracking. */
function changeFor(label: string, value: number | null, range: DateRange, firstCoreSyncAt: string | null): PaceChange {
  if (value === null || !firstCoreSyncAt) return { label, value, prev: null, reason: "No milestone history." };
  if (range.prevStart.toISOString() < firstCoreSyncAt) return { label, value, prev: null, reason: "The comparison period predates full milestone tracking; its count would be partial." };
  return { label, value, prev: submissionLedger(range.prevStart, range.prevEnd).length };
}

export function computeTeamPace(now: Date, commission: CommissionReport): TeamPaceData {
  const cfg = weeklyReportConfig();
  const cov = coverage();
  const firstCoreSyncAt = cov.firstCoreSyncAt ?? null;
  const names = userNames();
  const month = resolveRange("this_month", now);
  const subs = computeSubmissions(month, "all");
  const roster = repRoster(month);

  // ---- month to date ----
  const reps: TeamPaceRep[] = subs.rows
    .filter((r) => r.isRep && r.userId)
    .map((r) => {
      const rep = roster.byUserId.get(r.userId as string);
      const c = commission.reps[r.userId as string];
      const quota = c?.monthlyQuota ?? 0;
      const pace = rep ? monthPaceFor(rep, now, r.total, quota, cfg.workingDays) : null;
      const expectedToday = pace?.expectedToday ?? null;
      return {
        userId: r.userId as string,
        name: r.name,
        mtd: r.total,
        army: r.ca101,
        veteran: r.iauAll,
        quota,
        quotaNote: c?.quotaNote ?? null,
        manager: c?.manager ?? false,
        pct: quota > 0 ? r.total / quota : null,
        expectedToday,
        onPace: expectedToday === null ? true : r.total >= expectedToday - 1e-9,
      };
    });
  const quota = reps.reduce((s, r) => s + r.quota, 0);
  const mtd = subs.value;
  const isWorkingDay = (k: string) => cfg.workingDays.includes(nyParts(parseNyDay(k) as Date).wd);
  const allWd = dayKeysBetween(month.start, month.fullEnd).filter(isWorkingDay);
  const elapsedWd = dayKeysBetween(month.start, addDays(startOfDay(now), 1)).filter((k) => allWd.includes(k));
  const remainingWd = allWd.length - elapsedWd.length;
  const projected = mtd !== null && elapsedWd.length > 0 ? Math.round((mtd / elapsedWd.length) * allWd.length) : null;
  const neededPerDay = mtd !== null && quota > 0 && remainingWd > 0 ? Math.max(0, quota - mtd) / remainingWd : null;
  const expectedToday = quota > 0 && allWd.length > 0 ? (quota * elapsedWd.length) / allWd.length : null;

  // ---- week over week ----
  const thisWeekStart = startOfWeek(now);
  const weeks: PacePeriod[] = [];
  for (let back = WEEKS_BACK; back >= 0; back--) {
    const ws = addDays(thisWeekStart, -7 * back);
    const range = weekRange(ws, now);
    const goal = goalFor("programSubmissions", range);
    weeks.push(countPeriod({ key: `w:${nyDayKey(ws)}`, label: fmtRangeShort(ws, addDays(ws, 7), true), short: fmtRangeShort(ws, addDays(ws, 1)), start: ws, fullEnd: addDays(ws, 7), now, goal: goal ? goal.full : null, firstCoreSyncAt, names }));
  }
  const thisWeek = resolveRange("this_week", now);

  // ---- month over month ----
  const months: PacePeriod[] = [];
  for (let back = MONTHS_BACK; back >= 0; back--) {
    const ms = addMonths(month.start, -back);
    const me = addMonths(ms, 1);
    const g = teamQuotaFor(ms, me);
    months.push(countPeriod({ key: `m:${nyDayKey(ms).slice(0, 7)}`, label: monthLongFmt.format(ms), short: `${monthShortFmt.format(ms)} ${yy(ms)}`, start: ms, fullEnd: me, now, goal: g > 0 ? g : null, firstCoreSyncAt, names }));
  }

  // ---- year over year: the same calendar days last year (whole days), per the dashboard's same-elapsed-portion rule ----
  const p = nyParts(now);
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  const lyMonthStart = nyDate(p.y - 1, p.m, 1);
  const lyMonthEnd = addMonths(lyMonthStart, 1);
  // Through the same day of the month last year, whole days (the 1st plus today's day-of-month days), capped at that month's end.
  const lySameDayEnd = new Date(Math.min(addDays(lyMonthStart, p.d).getTime(), lyMonthEnd.getTime()));
  const yearStart = nyDate(p.y, 1, 1);
  const lyYearStart = nyDate(p.y - 1, 1, 1);
  const quotaMonth = teamQuotaFor(month.start, month.fullEnd);
  const quotaLyMonth = teamQuotaFor(lyMonthStart, lyMonthEnd);
  const ytdQuota = (from: Date, to: Date): number => {
    let t = 0;
    for (let ms = startOfMonth(from); ms.getTime() < to.getTime(); ms = addMonths(ms, 1)) t += teamQuotaFor(ms, addMonths(ms, 1));
    return t;
  };
  const offChart = (p: PacePeriod): PacePeriod => ({ ...p, goalOffChart: true });
  const yoy: PacePeriod[] = [
    countPeriod({ key: `y:month:${p.y - 1}`, label: `${fmtRangeShort(lyMonthStart, lySameDayEnd, true)} (same days)`, short: `${monthShortFmt.format(lyMonthStart)} ${yy(lyMonthStart)}`, start: lyMonthStart, fullEnd: lySameDayEnd, now, goal: quotaLyMonth > 0 ? quotaLyMonth : null, firstCoreSyncAt, names }),
    countPeriod({ key: `y:month:${p.y}`, label: `${fmtRangeShort(month.start, tomorrow, true)} (month to date)`, short: `${monthShortFmt.format(month.start)} ${yy(month.start)}`, start: month.start, fullEnd: month.fullEnd, now, goal: quotaMonth > 0 ? quotaMonth : null, firstCoreSyncAt, names }),
    offChart(countPeriod({ key: `y:ytd:${p.y - 1}`, label: `${fmtRangeShort(lyYearStart, lySameDayEnd, true)} (same days)`, short: `YTD ${yy(lyYearStart)}`, start: lyYearStart, fullEnd: lySameDayEnd, now, goal: ytdQuota(lyYearStart, lySameDayEnd) || null, firstCoreSyncAt, names })),
    offChart(countPeriod({ key: `y:ytd:${p.y}`, label: `${fmtRangeShort(yearStart, tomorrow, true)} (year to date)`, short: `YTD ${yy(yearStart)}`, start: yearStart, fullEnd: addMonths(yearStart, 12), now, goal: ytdQuota(yearStart, tomorrow) || null, firstCoreSyncAt, names })),
  ];
  const yoyChange = (label: string, cur: PacePeriod, prev: PacePeriod): PaceChange => (cur.combined === null ? { label, value: null, prev: null, reason: cur.unavailableReason } : prev.combined === null ? { label, value: cur.combined, prev: null, reason: prev.unavailableReason } : prev.partial ? { label, value: cur.combined, prev: null, reason: "Last year's count predates full milestone tracking and would be partial." } : { label, value: cur.combined, prev: prev.combined });

  const views: PaceView[] = [
    {
      key: "wow",
      title: "Week over week",
      periods: weeks,
      trend: true,
      changes: [changeFor("vs last week, same days so far", weeks[weeks.length - 1]?.combined ?? null, thisWeek, firstCoreSyncAt)],
      goalLabel: "team weekly goal",
    },
    {
      key: "mom",
      title: "Month over month",
      periods: months,
      trend: true,
      changes: [changeFor("vs last month, same days so far", months[months.length - 1]?.combined ?? null, month, firstCoreSyncAt)],
      goalLabel: "team monthly quota",
    },
    {
      key: "yoy",
      title: "Year over year",
      periods: yoy,
      breakAfter: 1,
      trend: false,
      changes: [yoyChange(`${monthLongFmt.format(month.start)} vs ${monthLongFmt.format(lyMonthStart)}, same days`, yoy[1], yoy[0]), yoyChange(`year to date vs ${p.y - 1}, same days`, yoy[3], yoy[2])],
      goalLabel: "team monthly quota",
    },
  ];

  const workingDayNames = cfg.workingDays.map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ");
  return {
    monthLabel: commission.monthLabel,
    monthShort: `${fmtDay(month.start)} – ${fmtDay(new Date(month.fullEnd.getTime() - 1))}`,
    mtd,
    unavailableReason: subs.unavailableReason,
    army: subs.ca101,
    veteran: subs.iauAll,
    others: subs.others?.total ?? 0,
    quota,
    quotaPct: quota > 0 && mtd !== null ? mtd / quota : null,
    quotaStatus: quota > 0 && mtd !== null ? quotaStatus(mtd / quota, commission.monthElapsedFraction) : "neutral",
    expectedToday,
    onPace: expectedToday === null || mtd === null ? true : mtd >= expectedToday - 1e-9,
    projected,
    neededPerDay,
    workingDaysTotal: allWd.length,
    workingDaysElapsed: elapsedWd.length,
    workingDaysRemaining: remainingWd,
    reps,
    views,
    notes: [
      "Month to date — the team's combined submissions this calendar month (CA 101 submitted + IAU App Submitted, every semester): the same list and the same total as the Program Submissions table above for This Month, including submissions credited to users who are not sales reps.",
      "Team quota — the sum of the roster reps' monthly quotas (config/sales-reps.json, the quotas in force on the month's last day), each pro-rated for a rep who joined or left during the month exactly as the table's Monthly quota column shows it; a manager has no quota and adds nothing to the sum, while their submissions still count in the team total. Expected by today spreads the team quota evenly over the month's working days; the mark on the bar shows it.",
      `Working days — ${workingDayNames} (config/weekly-report.json). Projected month-end carries the team's rate per working day to the end of the month; Needed per working day spreads the gap to quota over the working days left.`,
      "Per-rep bars — each rep's month-to-date combined submissions over their own quota, the figures of the rep's My pace card; the small mark is where that rep would be at an even pace over their own working days on the team. A manager has no quota: their row shows the count only and is not judged.",
      "Comparison chart — every bar is the same submission ledger counted for that period, split Army (CA 101 submitted) and Veteran (IAU App Submitted, every semester); the number above a bar is the combined total. Week over week: the last 12 completed Monday-to-Sunday weeks plus the week in progress; the dashed yellow line is the team's current weekly goal (the sum of the goals of the reps on the team this week), drawn straight across the whole chart, while each bar's tooltip gives the goal that week was judged by (the rates in force at the week's end, so earlier weeks keep their own goals). Month over month: the last 12 calendar months plus this month, the dashed line this month's team quota, each tooltip the quota in force at that month's end. Year over year: this month against the same calendar days last year (the dashed line is this month's team quota), and the year to date against the same days last year (the summed monthly quotas are given in the tooltip rather than drawn, so they do not dwarf the bars).",
      "Change pill — the current period so far against the same elapsed portion of the prior period (the dashboard's comparison rule), so a week in progress is compared with the same days of last week.",
      "Drilldown — click a bar for the submissions behind it, one row per contact and stage with the credited rep; the row count matches the bar.",
      `Limitation: milestone tracking began ${cov.firstCoreSyncAt ? fmtDay(new Date(cov.firstCoreSyncAt)) : "with the first sync"}; bars that start before that date are marked partial (only contacts still in the stage at the first sync are known for those days), periods before ${fmtDay(new Date(HISTORY_START))} have no data, and a change pill whose comparison period predates full tracking is left out rather than compared against a partial count.`,
    ],
  };
}
