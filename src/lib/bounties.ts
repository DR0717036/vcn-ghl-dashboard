// Bounties (owner request 2026-11-18): the weekly bounty (first rep in a
// Monday-to-Sunday week to reach N combined submissions) and the semester
// races (most IAU App Submissions, or most Enrolled / Won, for one semester
// inside a window; one race per semester since 2026-12-17, docs/DECISIONS.md
// #117), as config/bounties.json describes them. Shown on the rep dashboard's Bounties card, as a compact
// card in the admin Rep Performance section, and as a line in the Sunday
// report. Counts come from the same milestone events as the scorecard
// (first entry per contact, credited to the opportunity owner at the event);
// weekly winners are remembered in the cache table bounty_claims. Reads the
// cache only; nothing here touches GHL.

import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { addDays, fmtDay, nyDayKey, parseNyDay, resolveRange, startOfWeek } from "@/lib/dates";
import { semesterByKey, trackedMilestones } from "@/lib/mapping-config";
import { activeReps, type Rep } from "@/lib/reps";
import { bountyWindow } from "@/lib/semesterRules";
import { submissionEvents, submissionLedger } from "@/lib/submissions";
import { HISTORY_START } from "@/lib/sync/core";
import { semesterWonStageIds } from "@/lib/wonCards";
import { wonOpps } from "@/lib/wonRow";

const FILE = path.join(process.cwd(), "config", "bounties.json");

export interface WeeklyBountyConfig {
  enabled: boolean;
  amount: number;
  target: number;
  title: string;
  counts: string;
  /** Winners are recorded from the week containing this day (YYYY-MM-DD) onward. */
  since: string | null;
}

export type SemesterBountyCounts = "submitted" | "won";

export interface SemesterBountyConfig {
  enabled: boolean;
  amount: number;
  semester: string;
  title: string;
  /** What the race counts: IAU App Submitted entries, or Enrolled / Won in the semester's stage. */
  counts: SemesterBountyCounts;
  /** First New York day of the race (null = since milestone tracking began). */
  from: string | null;
  /** Last New York day of the race, inclusive (null = open-ended). Once it has passed the race is final. */
  to: string | null;
}

export interface BountiesConfig {
  weekly: WeeklyBountyConfig | null;
  /** One race per entry (config key `semesters`; an older single `semester` object still loads as one race). */
  semesters: SemesterBountyConfig[];
}

let cache: { mtimeMs: number; cfg: BountiesConfig } | null = null;

const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : d);
const str = (v: unknown, d: string) => (typeof v === "string" && v.trim() ? v.trim() : d);
const day = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && parseNyDay(v) ? v : null);

/** config/bounties.json, re-read when the file changes on disk. Missing file = no bounties. */
export function bountiesConfig(): BountiesConfig {
  if (!fs.existsSync(FILE)) return { weekly: null, semesters: [] };
  const mtimeMs = fs.statSync(FILE).mtimeMs;
  if (cache && cache.mtimeMs === mtimeMs) return cache.cfg;
  const raw = JSON.parse(fs.readFileSync(FILE, "utf8")) as Record<string, unknown>;
  const w = (raw.weekly ?? null) as Record<string, unknown> | null;
  const semRaw = Array.isArray(raw.semesters) ? (raw.semesters as Record<string, unknown>[]) : raw.semester && typeof raw.semester === "object" ? [raw.semester as Record<string, unknown>] : [];
  const target = w ? Math.max(1, Math.round(num(w.target, 6))) : 6;
  const cfg: BountiesConfig = {
    weekly: w && w.enabled !== false ? { enabled: true, amount: num(w.amount, 0), target, title: str(w.title, `first rep this week to reach ${target} submissions`), counts: str(w.counts, "IAU App Submitted + Army CA 101 submitted, mixed"), since: day(w.since) } : null,
    semesters: semRaw
      .filter((s) => s && s.enabled !== false && typeof s.semester === "string" && s.semester.trim())
      .map((s) => {
        const counts: SemesterBountyCounts = s.counts === "won" ? "won" : "submitted";
        return { enabled: true, amount: num(s.amount, 0), semester: str(s.semester, ""), title: str(s.title, counts === "won" ? "most IAU enrollments" : "most IAU App Submissions"), counts, from: day(s.from), to: day(s.to) };
      }),
  };
  cache = { mtimeMs, cfg };
  return cfg;
}

export interface Standing {
  userId: string;
  name: string;
  initials: string;
  photoUrl: string | null;
  count: number;
  /** 1-based place; ties share a place. */
  place: number;
  /** When the rep's count reached its current value (ISO), or null at 0. */
  lastAt: string | null;
  /** For the weekly bounty: when the rep reached the target (ISO), or null. */
  reachedAt: string | null;
}

export interface WeeklyWinner {
  weekStart: string;
  weekLabel: string;
  userId: string;
  name: string;
  amount: number;
  count: number;
  reachedAt: string;
  dayText: string;
}

export interface WeeklyBounty {
  amount: number;
  target: number;
  title: string;
  counts: string;
  weekStart: string;
  /** "Nov 16 – Nov 22" */
  weekLabel: string;
  /** "Sunday, Nov 22, 11:59 PM" */
  endsText: string;
  /** True for the week in progress. */
  open: boolean;
  standings: Standing[];
  leader: Standing | null;
  claimed: WeeklyWinner | null;
  /** Earlier weeks' winners from the cache, newest first. */
  recentWinners: WeeklyWinner[];
}

export interface SemesterBounty {
  amount: number;
  title: string;
  semester: { key: string; label: string; short: string };
  /** What the race counts. */
  counts: SemesterBountyCounts;
  /** "IAU App Submitted" or "Enrolled / Won". */
  countsLabel: string;
  /** "since tracking began" or "Dec 14, 2026 – today" or "Oct 20 – Dec 31, 2026" */
  windowText: string;
  from: string | null;
  to: string | null;
  /** True while the race is running. */
  open: boolean;
  /** True once the race's last day has passed: the standings are its final count. */
  final: boolean;
  notStarted: boolean;
  /** "ends Thursday, Dec 31, 11:59 PM" / "final · ended Dec 31, 2026" / "open-ended" */
  endsText: string;
  standings: Standing[];
  leader: Standing | null;
  /** The leader of a final race with at least one counted event (ties: the first listed shares the place). */
  winner: Standing | null;
}

export interface BountyBoard {
  asOf: string;
  weekly: WeeklyBounty | null;
  /** Every configured semester race, open ones first, then final ones. */
  semesters: SemesterBounty[];
  notes: string[];
}

const usd = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const n = (v: number) => v.toLocaleString("en-US");

function initialsOf(name: string): string {
  const parts = name.replace(/[.]/g, "").split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
}

function photoFor(rel: string | undefined): string | null {
  if (!rel) return null;
  const clean = rel.replace(/^\/+/, "");
  return fs.existsSync(path.join(process.cwd(), "public", clean)) ? `/${clean}` : null;
}

/** "Tue, Nov 17" */
function dayText(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-US", { weekday: "short", timeZone: "America/New_York" })}, ${fmtDay(d)}`;
}

/** Standings for a set of timed events credited to GHL user ids, over the given reps. */
function standingsFor(reps: Rep[], events: { userId: string | null; time: string }[], target: number | null): Standing[] {
  const byUser = new Map<string, string[]>();
  for (const e of events) {
    if (!e.userId) continue;
    const list = byUser.get(e.userId) ?? [];
    list.push(e.time);
    byUser.set(e.userId, list);
  }
  const rows = reps.map((r) => {
    const times = (byUser.get(r.userId) ?? []).sort();
    return { userId: r.userId, name: r.name, initials: initialsOf(r.name), photoUrl: photoFor(r.photo), count: times.length, place: 0, lastAt: times.length ? times[times.length - 1] : null, reachedAt: target !== null && times.length >= target ? times[target - 1] : null };
  });
  // Most first; among equals, whoever got there first.
  rows.sort((a, b) => b.count - a.count || (a.lastAt ?? "").localeCompare(b.lastAt ?? "") || a.name.localeCompare(b.name));
  for (const r of rows) r.place = 1 + rows.filter((x) => x.count > r.count).length;
  return rows;
}

function ensureTable(): void {
  getDb().exec(`
    CREATE TABLE IF NOT EXISTS bounty_claims (
      kind        TEXT NOT NULL,      -- weekly
      period_key  TEXT NOT NULL,      -- Monday of the week, YYYY-MM-DD (America/New_York)
      user_id     TEXT NOT NULL,
      name        TEXT NOT NULL,
      amount      REAL NOT NULL,
      count       INTEGER NOT NULL,
      reached_at  TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      PRIMARY KEY (kind, period_key)
    );
  `);
}

interface ClaimRow {
  period_key: string;
  user_id: string;
  name: string;
  amount: number;
  count: number;
  reached_at: string;
}

function winnerOf(row: ClaimRow): WeeklyWinner {
  const ws = parseNyDay(row.period_key) as Date;
  return { weekStart: row.period_key, weekLabel: `${fmtDay(ws)} – ${fmtDay(addDays(ws, 6))}`, userId: row.user_id, name: row.name, amount: row.amount, count: row.count, reachedAt: row.reached_at, dayText: dayText(row.reached_at) };
}

/**
 * The weekly bounty for the week starting `weekStart` (a Monday), as of
 * `now`: standings, the leader, and the claimant (the first rep whose
 * target-th submission of the week came earliest). A claim, once seen, is
 * written to bounty_claims so the winner stays on record even if an event
 * is later re-filed; the stored row wins over a recomputation.
 */
export function computeWeeklyBounty(cfg: WeeklyBountyConfig, weekStart: Date, now: Date): WeeklyBounty {
  ensureTable();
  const db = getDb();
  const ws = startOfWeek(weekStart);
  const weekEnd = addDays(ws, 7);
  const open = now.getTime() < weekEnd.getTime();
  const end = open ? now : weekEnd;
  const key = nyDayKey(ws);
  const reps = activeReps(end);
  const events = submissionEvents(ws, end);
  const standings = standingsFor(reps, events, cfg.target);
  const leader = standings.find((s) => s.count > 0) ?? null;

  const stored = db.prepare(`SELECT period_key, user_id, name, amount, count, reached_at FROM bounty_claims WHERE kind = 'weekly' AND period_key = ?`).get(key) as ClaimRow | undefined;
  let claimed: WeeklyWinner | null = stored ? winnerOf(stored) : null;
  if (!claimed) {
    const reached = standings.filter((s) => s.reachedAt).sort((a, b) => (a.reachedAt as string).localeCompare(b.reachedAt as string));
    const first = reached[0];
    const sinceOk = !cfg.since || key >= nyDayKey(startOfWeek(parseNyDay(cfg.since) as Date));
    if (first && first.reachedAt) {
      const row: ClaimRow = { period_key: key, user_id: first.userId, name: first.name, amount: cfg.amount, count: cfg.target, reached_at: first.reachedAt };
      if (sinceOk) db.prepare(`INSERT OR IGNORE INTO bounty_claims (kind, period_key, user_id, name, amount, count, reached_at, recorded_at) VALUES ('weekly', ?, ?, ?, ?, ?, ?, ?)`).run(row.period_key, row.user_id, row.name, row.amount, row.count, row.reached_at, new Date().toISOString());
      claimed = winnerOf(row);
    }
  }
  const recent = (db.prepare(`SELECT period_key, user_id, name, amount, count, reached_at FROM bounty_claims WHERE kind = 'weekly' AND period_key < ? ORDER BY period_key DESC LIMIT 6`).all(key) as unknown as ClaimRow[]).map(winnerOf);
  const sunday = addDays(ws, 6);
  return {
    amount: cfg.amount,
    target: cfg.target,
    title: cfg.title,
    counts: cfg.counts,
    weekStart: key,
    weekLabel: `${fmtDay(ws)} – ${fmtDay(sunday)}`,
    endsText: `Sunday, ${fmtDay(sunday)}, 11:59 PM`,
    open,
    standings,
    leader,
    claimed,
    recentWinners: recent,
  };
}

/** Earlier weeks' claims that were never seen live (for example after a redeploy): recompute from events and record them. */
export function backfillWeeklyWinners(cfg: WeeklyBountyConfig, now: Date, weeks = 8): void {
  if (!cfg.since) return;
  const first = startOfWeek(parseNyDay(cfg.since) as Date);
  const thisWeek = startOfWeek(now);
  for (let back = 1; back <= weeks; back++) {
    const ws = addDays(thisWeek, -7 * back);
    if (ws.getTime() < first.getTime()) break;
    computeWeeklyBounty(cfg, ws, now);
  }
}

const nyDayEnd = (d: string): Date | undefined => {
  const x = parseNyDay(d);
  return x ? addDays(x, 1) : undefined;
};

/**
 * One semester race: the configured semester's IAU App Submitted entries (or
 * its Enrolled / Won, by the owner at the won event) inside the race's
 * window, per rep on the team today. A race whose last day has passed is
 * final and keeps its standings.
 */
export function computeSemesterBounty(cfg: SemesterBountyConfig, now: Date): SemesterBounty | null {
  const sem = semesterByKey(cfg.semester);
  if (!sem) return null;
  const win = bountyWindow(cfg.from, cfg.to, now, HISTORY_START, parseNyDay, nyDayEnd);
  let events: { userId: string | null; time: string }[] = [];
  if (cfg.counts === "won") {
    const stageIds = new Set(semesterWonStageIds(sem));
    if (stageIds.size === 0) return null;
    // Wons in the semester's Enrolled Won or Claimed NGT Won stages (the same list as the Enrolled / Won · <semester> card), credited to the owner at the won event.
    const range = resolveRange("custom", now, { from: cfg.from ?? HISTORY_START.slice(0, 10), to: cfg.to ?? nyDayKey(now) });
    events = wonOpps("period", range)
      .filter((o) => o.programKind === "veteran" && stageIds.has(o.stageId) && o.wonAt !== null && o.wonAt >= win.start && o.wonAt < win.end)
      .map((o) => ({ userId: o.assignedTo, time: o.wonAt as string }));
  } else {
    const m = trackedMilestones().find((x) => x.key === sem.submittedKey);
    if (!m) return null;
    // The semester's IAU App submissions from the shared ledger (the same list Program Submissions counts).
    events = submissionLedger(new Date(win.start), new Date(win.end))
      .filter((x) => x.key === m.key)
      .map((x) => ({ userId: x.userId, time: x.time }));
  }
  const standings = standingsFor(activeReps(now), events, null);
  const fromDate = cfg.from ? parseNyDay(cfg.from) : undefined;
  const toDate = cfg.to ? parseNyDay(cfg.to) : undefined;
  const fromText = fromDate ? fmtDay(fromDate) : "since tracking began";
  const windowText = toDate ? `${fromText} – ${fmtDay(toDate)}` : fromDate ? `${fromText} – today` : fromText;
  const endsText = win.final && toDate ? `final · ended ${fmtDay(toDate)}` : win.notStarted && fromDate ? `starts ${fmtDay(fromDate)}` : toDate ? `ends ${toDate.toLocaleDateString("en-US", { weekday: "long", timeZone: "America/New_York" })}, ${fmtDay(toDate)}, 11:59 PM` : "open-ended";
  const leader = standings.find((s) => s.count > 0) ?? null;
  return {
    amount: cfg.amount,
    title: cfg.title,
    semester: { key: sem.key, label: sem.label, short: sem.short },
    counts: cfg.counts,
    countsLabel: cfg.counts === "won" ? "Enrolled / Won" : "IAU App Submitted",
    windowText,
    from: cfg.from,
    to: cfg.to,
    open: win.open,
    final: win.final,
    notStarted: win.notStarted,
    endsText,
    standings,
    leader,
    winner: win.final ? leader : null,
  };
}

/** Both bounties as of `now`; `weekStart` picks another week for the weekly one (the Sunday report). */
export function computeBountyBoard(now: Date, weekStart: Date = startOfWeek(now)): BountyBoard {
  const cfg = bountiesConfig();
  let weekly: WeeklyBounty | null = null;
  if (cfg.weekly) {
    backfillWeeklyWinners(cfg.weekly, now);
    weekly = computeWeeklyBounty(cfg.weekly, weekStart, now);
  }
  const semestersList = cfg.semesters.map((c) => computeSemesterBounty(c, now)).filter((x): x is SemesterBounty => x !== null);
  semestersList.sort((a, b) => Number(a.final) - Number(b.final));
  const notes = [
    "Bounties are set in config/bounties.json; the amounts are the owner's, not commission, and the official payout decision is made outside this dashboard.",
    ...(weekly ? [`Weekly bounty — ${usd(weekly.amount)} to the ${weekly.title} (${weekly.counts}): combined submissions inside the Monday-to-Sunday week (New York), the same first-entry-per-contact events as Program Submissions, credited to the opportunity owner at the event. The first rep whose ${n(weekly.target)}th submission of the week lands claims it; it resets every Monday, and winners are kept in the cache from the week of ${cfg.weekly?.since ?? "the bounty's start"}.`] : []),
    ...semestersList.map((s) =>
      s.counts === "won"
        ? `${s.semester.label} race — ${usd(s.amount)} to the rep with the ${s.title}: opportunities that became won in the "Enrolled Won (${s.semester.label})" stage (status won, once per opportunity id), credited to the owner at the won event, ${s.windowText}, among the reps on the team today; ties share a place${s.final ? "; the race is final" : ""}.`
        : `${s.semester.label} race — ${usd(s.amount)} to the rep with the ${s.title}: IAU App Submitted (${s.semester.label}) first entries per contact, ${s.windowText}, among the reps on the team today; ties share a place${s.final ? "; the race is final" : ""}.`,
    ),
  ];
  return { asOf: now.toISOString(), weekly, semesters: semestersList, notes };
}

/** One rep's view of a bounty's standings. */
export function standingOf(standings: Standing[], userId: string): Standing | null {
  return standings.find((s) => s.userId === userId) ?? null;
}
