// Admin "Enrolled / Won" cards in the Submissions section (owner request
// 2026-12-07): the team-wide version of the rep page's two won cards.
//   Enrolled / Won · Army — Army CA pipeline, opportunity status = won, the
//     first won transition per opportunity id inside the period.
//   Enrolled / Won · <semester> — Veteran G.I. Bill wons whose won event
//     happened in the selected semester's "Enrolled Won (<semester>)" stage.
// Both are filters of wonOpps("period"), the same list the Won
// Opportunities section's "Became Won During Period" figures come from, so
// the Army card equals that section's Army CA pipeline total and the
// semester card equals its Current Programs stage row; the rep cards
// (src/lib/me/submissions.ts, repWonIn) are the same list narrowed to the
// opportunity owner at the won event, so the per-rep counts add up to the
// card. src/lib/reconcile.ts and tests/reconcile.test.mjs assert all of
// that. Opportunity Value is the value on the opportunity at the won event:
// never revenue, cash, or commission. Reads the cache only; never GHL.

import { buckets, fill, type TimeSeries } from "@/lib/charts";
import type { DateRange } from "@/lib/dates";
import { goalFor, type Goal } from "@/lib/goals";
import { trackedMilestones, type Semester, claimedWonStages, wonStageAliases } from "@/lib/mapping-config";
import { coverage } from "@/lib/metrics";
import { userNames } from "@/lib/milestones";
import { activeReps } from "@/lib/reps";
import { totalsOf, wonOpps, type WonOpp } from "@/lib/wonRow";

/** The goal key (config/goals.json) of the Army card; the semester card uses the semester's wonKey milestone key. */
export const WON_ARMY_GOAL_KEY = "wonArmy";

export interface WonCardRep {
  userId: string | null;
  name: string;
  count: number;
  value: number;
  /** False for owners who are not on the sales-rep roster (and for wons with no owner). */
  onRoster: boolean;
}

export interface WonCardResult {
  /** data-kpi id and goal key: "wonArmy" or the semester's wonKey (e.g. "vet_enrolled_won_ss1_2027"). */
  key: string;
  title: string;
  subtitle: string;
  program: "army" | "veteran";
  programLabel: string;
  semester: { key: string; label: string; short: string } | null;
  /** The won stage(s) counted: the semester's Enrolled Won stage, or every Army CA stage the wons were in. */
  stageNames: string[];
  /** Won opportunities (status = won, first won event in the period). */
  count: number;
  /** Distinct contacts behind them. */
  contacts: number;
  /** Opportunity Value at the won event, summed; valueMissing = wons without a value. */
  value: number;
  valueMissing: number;
  prev: number | null;
  prevValue: number | null;
  prevUnavailableReason?: string;
  /** True when the period starts before the first sync (won events before it are unknown). */
  partialHistory: boolean;
  goal: Goal | null;
  /** Per bucket: count = wons, value = Opportunity Value. */
  series: TimeSeries;
  /** By the opportunity owner at the won event, most first; owners off the roster and "no owner" included so the lines add up to the count. */
  reps: WonCardRep[];
  /** /api/drilldown query (without the range), e.g. "kind=won&which=program&arg=army&mode=period". */
  drillQuery: string;
  notes: string[];
}

/** The stage id of a semester's Enrolled Won stage (config/ghl-mapping.json milestones, the semester's wonKey). */
export function semesterWonStage(semester: Semester): { stageId: string; stageName: string } | null {
  const m = trackedMilestones().find((x) => x.key === semester.wonKey);
  return m ? { stageId: m.stageId, stageName: m.stageName } : null;
}

/**
 * THE list behind every Enrolled / Won figure: opportunities that first
 * became won inside the range, in the program's pipeline and, for a
 * Veteran semester, won in that semester's Enrolled Won stage. The rep
 * cards narrow it to the opportunity owner at the won event.
 */
export function wonListFor(range: DateRange, program: "army" | "veteran", semester: Semester | null): WonOpp[] {
  const ids = semester ? new Set(semesterWonStageIds(semester)) : null;
  return wonOpps("period", range).filter((o) => o.programKind === program && (!ids || ids.has(o.stageId)));
}

/**
 * Every stage id a semester's won may have been recorded in (decision #118): its Enrolled Won stage, then its
 * "Claimed NGT Won <semester>" stages — contacts NGT has already paid for are Enrolled / Won for that semester too.
 * A contact that became won in Enrolled Won and was then moved to Claimed counts once, at its first won.
 */
export function semesterWonStageIds(semester: Semester): string[] {
  const stage = semesterWonStage(semester);
  return stage ? wonStageAliases(stage.stageId, semester.key) : [];
}

/** The names of a semester's won stages, Enrolled Won first, then its Claimed NGT Won stages. */
export function semesterWonStageNames(semester: Semester): string[] {
  const stage = semesterWonStage(semester);
  if (!stage) return [semester.wonKey];
  return [stage.stageName, ...claimedWonStages().filter((c) => c.semesterKey === semester.key || c.groupKey === semester.key).map((c) => c.stageName)];
}

function prevRangeOf(range: DateRange): DateRange {
  return { ...range, start: range.prevStart, end: range.prevEnd, fullEnd: range.prevEnd, partial: false };
}

export function computeWonCard(range: DateRange, program: "army" | "veteran", semester: Semester | null): WonCardResult {
  const list = wonListFor(range, program, semester);
  const prevList = wonListFor(prevRangeOf(range), program, semester);
  const totals = totalsOf(list);
  const prevTotals = totalsOf(prevList);
  const cov = coverage();
  const start = range.start.toISOString();
  const partialHistory = !cov.firstCoreSyncAt || start < cov.firstCoreSyncAt;
  const prevPartial = !cov.firstCoreSyncAt || range.prevStart.toISOString() < cov.firstCoreSyncAt;
  const stage = semester ? semesterWonStage(semester) : null;
  const stageNames = semester ? semesterWonStageNames(semester) : [...new Set(list.map((o) => o.stageName))].sort();
  const programLabel = program === "army" ? "Army CA" : "Veteran G.I. Bill";
  const key = program === "army" ? WON_ARMY_GOAL_KEY : (semester?.wonKey ?? "wonVeteran");
  const title = program === "army" ? "Enrolled / Won · Army" : `Enrolled / Won · ${semester?.short ?? "Veteran"}`;
  const subtitle = semester ? `${programLabel} · ${semester.label} · "${stageNames[0]}" · status won · became won in period` : `${programLabel} pipeline · status won · became won in period`;

  // per owner at the won event
  const names = userNames();
  const roster = new Map(activeReps(range).map((r) => [r.userId, r.name]));
  const byRep = new Map<string, WonCardRep>();
  for (const o of list) {
    const id = o.assignedTo ?? "";
    const cur = byRep.get(id) ?? { userId: o.assignedTo, name: o.assignedTo ? (roster.get(o.assignedTo) ?? names.get(o.assignedTo) ?? o.assignedTo) : "No owner", count: 0, value: 0, onRoster: o.assignedTo ? roster.has(o.assignedTo) : false };
    cur.count += 1;
    cur.value += o.value ?? 0;
    byRep.set(id, cur);
  }
  const reps = [...byRep.values()].sort((a, b) => b.count - a.count || b.value - a.value || a.name.localeCompare(b.name));

  const b = buckets(range.start, range.end);
  const series: TimeSeries = {
    grouping: b.grouping,
    points: fill(b, list.filter((o) => o.wonAt).map((o) => ({ t: o.wonAt as string, c: 1, v: o.value ?? 0 }))),
    total: list.length,
  };
  const goal = goalFor(key, range);
  const drillQuery = semester && stage ? `kind=won&which=stage&arg=${encodeURIComponent(semesterWonStageIds(semester).join(","))}&mode=period` : `kind=won&which=program&arg=${program}&mode=period`;
  const notes = [
    semester
      ? `Won — opportunity status = won (the first won transition, once per opportunity id) inside the period, in the ${programLabel} pipeline, counted when the opportunity was won in the "${stageNames[0]}" stage${stageNames.length > 1 ? ` or in ${stageNames.slice(1).map((s) => `"${s}"`).join(" / ")} (contacts NGT has already paid for; a contact won in Enrolled Won and then moved to Claimed counts once)` : ""}; wons in another Veteran stage are on the Won Opportunities section, not here. Switch the semester with the dropdown on the ${semester.short} Application Submissions card.`
      : `Won — opportunity status = won (the first won transition, once per opportunity id) inside the period, in the ${programLabel} pipeline, whatever stage it was won in${stageNames.length > 0 ? ` (${stageNames.map((s) => `"${s}"`).join(", ")})` : ""}.`,
    "Same list as the Won Opportunities section in Became Won During Period mode and as each rep's own Enrolled / Won card, which is this list narrowed to the opportunity owner at the won event; the per-owner lines in Details add up to the count.",
    "Opportunity Value — the value on the opportunity at the won event; not revenue, cash, or commission.",
    "Chart — two scales: wons on the left axis, Opportunity Value on the right; read each line against its own axis.",
    goal ? `Goal — ${goal.basis}.` : `Goal — none set. To set one, add "${key}" to perRepPerWeek in config/goals.json and remove it from noGoal.`,
  ];
  return {
    key,
    title,
    subtitle,
    program,
    programLabel,
    semester: semester ? { key: semester.key, label: semester.label, short: semester.short } : null,
    stageNames,
    count: totals.count,
    contacts: new Set(list.map((o) => o.contactId ?? `opp:${o.id}`)).size,
    value: totals.value,
    valueMissing: totals.valueMissing,
    prev: prevTotals.count,
    prevValue: prevTotals.value,
    prevUnavailableReason: prevPartial ? "Comparison period predates the first sync; prior-period wons before it are unknown." : undefined,
    partialHistory,
    goal,
    series,
    reps,
    drillQuery,
    notes,
  };
}
