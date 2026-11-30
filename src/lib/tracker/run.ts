// Runs the tracker cross-check: reads every mapped tab of the published
// Google Sheet, compares it with the submission ledger for the current and
// the previous calendar month, stores the report in the cache
// (tracker_checks) and keeps the list of mismatches (tracker_mismatches) so
// the daily alert can report only what is new. Called after every automatic
// sync and on demand from /api/admin/tracker. Reads GHL data from the cache
// only; the only network calls go to docs.google.com (GET). Nothing is
// written to the sheet or to GHL.

import { getDb } from "@/lib/db";
import { addMonths, startOfMonth } from "@/lib/dates";
import { salesReps } from "@/lib/reps";
import { buildContext, compareRep, type MismatchRow, type RepCompare } from "./compare";
import { trackerConfig } from "./config";
import { discoverTabs, fetchTabCsv, parseTab, type SheetRow, type SheetTab } from "./sheet";

export interface TrackerReport {
  startedAt: string;
  finishedAt: string;
  /** The compared months, YYYY-MM, oldest first. */
  monthKeys: string[];
  tolerance: number;
  publishedUrl: string;
  tabs: SheetTab[];
  /** Tabs on the sheet that are neither mapped to a rep nor ignored: need the owner's decision. */
  unmappedTabs: SheetTab[];
  /** Mapped tab names that the sheet no longer has. */
  missingTabs: string[];
  reps: RepCompare[];
  totals: { matched: number; sheetOnly: number; dashboardOnly: number };
  allMatch: boolean;
  error?: string;
}

export interface TrackerCheckRow {
  id: number;
  started_at: string;
  finished_at: string | null;
  ok: number | null;
  summary: string | null;
  triggered_by: string | null;
}

let running = false;

export function isTrackerRunning(): boolean {
  return running;
}

/** Run the whole check now. Never throws: a failed fetch becomes a report with `error`. */
export async function runTrackerCheck(triggeredBy = "scheduler", now: Date = new Date()): Promise<TrackerReport> {
  if (running) throw new Error("A tracker check is already running.");
  running = true;
  const db = getDb();
  const startedAt = now.toISOString();
  const id = Number(db.prepare(`INSERT INTO tracker_checks (started_at, triggered_by) VALUES (?, ?)`).run(startedAt, triggeredBy).lastInsertRowid);
  const cfg = trackerConfig();
  const windowStart = startOfMonth(addMonths(now, -1));
  let report: TrackerReport = { startedAt, finishedAt: startedAt, monthKeys: [], tolerance: cfg.dateToleranceDays, publishedUrl: cfg.publishedUrl, tabs: [], unmappedTabs: [], missingTabs: [], reps: [], totals: { matched: 0, sheetOnly: 0, dashboardOnly: 0 }, allMatch: false };
  try {
    if (!cfg.enabled) throw new Error("config/tracker-sheets.json has enabled: false");
    if (!cfg.publishedUrl) throw new Error("config/tracker-sheets.json has no publishedUrl");
    const tabs = await discoverTabs(cfg.publishedUrl);
    const byName = new Map(tabs.map((t) => [t.name, t]));
    const mapped = Object.entries(cfg.tabs);
    const ignored = new Set(cfg.ignoredTabs);
    const unmappedTabs = tabs.filter((t) => !cfg.tabs[t.name] && !ignored.has(t.name));
    const missingTabs = mapped.filter(([name]) => !byName.has(name)).map(([name]) => name);

    // Read every mapped tab first (the "other tab" reason needs all rows).
    const parsed: { name: string; userId: string; tab: SheetTab | undefined; rows: SheetRow[]; unreadable: number; error?: string }[] = [];
    for (const [name, userId] of mapped) {
      const tab = byName.get(name);
      if (!tab) {
        parsed.push({ name, userId, tab, rows: [], unreadable: 0, error: `The sheet has no tab named "${name}" (tabs: ${tabs.map((t) => t.name).join(", ")}).` });
        continue;
      }
      try {
        const p = parseTab(name, await withRetry(() => fetchTabCsv(cfg.publishedUrl, tab.gid)));
        // Rows whose sheet stage says the lead never submitted (No Submission, Lost) are not logged submissions (owner decision 2026-11-30).
        const rows = p.rows.filter((row) => !cfg.notLoggedStages.includes(row.stage.trim().toLowerCase()));
        parsed.push({ name, userId, tab, rows, unreadable: rows.filter((row) => row.day === null).length, error: p.headerFound ? undefined : `The "${name}" tab has no "Slot #" header row, so no submissions could be read.` });
      } catch (e) {
        parsed.push({ name, userId, tab, rows: [], unreadable: 0, error: `Could not read the "${name}" tab: ${(e as Error).message}` });
      }
    }
    const allRows = parsed.flatMap((p) => p.rows);
    const ctx = buildContext(now, windowStart, allRows, cfg.dateToleranceDays);
    const reps: RepCompare[] = parsed.map((p) => {
      const rep = salesReps.find((r) => r.userId === p.userId);
      const repName = rep?.name ?? p.name;
      // A tab that could not be read sits this check out: comparing an empty tab would turn every counted submission into "not logged".
      if (p.error) return { userId: p.userId, repName, tab: p.name, gid: p.tab?.gid ?? null, error: p.error, sheetRows: 0, dashboardRows: 0, matched: [], mismatches: [], months: {}, unreadableDates: 0 };
      return compareRep({ userId: p.userId, name: repName }, p.name, p.tab?.gid ?? null, p.rows, p.unreadable, ctx);
    });
    const totals = reps.reduce((t, r) => ({ matched: t.matched + r.matched.length, sheetOnly: t.sheetOnly + r.mismatches.filter((m) => m.side === "sheet_only").length, dashboardOnly: t.dashboardOnly + r.mismatches.filter((m) => m.side === "dashboard_only").length }), { matched: 0, sheetOnly: 0, dashboardOnly: 0 });
    report = { ...report, monthKeys: ctx.monthKeys, tabs, unmappedTabs, missingTabs, reps, totals, allMatch: totals.sheetOnly === 0 && totals.dashboardOnly === 0 && reps.every((r) => !r.error) && unmappedTabs.length === 0 && missingTabs.length === 0 };
    rememberMismatches(reps.flatMap((r) => r.mismatches), startedAt, new Set(reps.filter((r) => !r.error).map((r) => r.userId)));
  } catch (e) {
    report.error = (e as Error).message;
  } finally {
    report.finishedAt = new Date().toISOString();
    const summary = report.error
      ? `Check failed: ${report.error}`
      : `${report.reps.length} tab${report.reps.length === 1 ? "" : "s"} compared for ${report.monthKeys.join(" and ")}: ${report.totals.matched} matched, ${report.totals.sheetOnly} logged but not counted, ${report.totals.dashboardOnly} counted but not logged` +
        (report.unmappedTabs.length ? `; ${report.unmappedTabs.length} tab${report.unmappedTabs.length === 1 ? "" : "s"} need a decision (${report.unmappedTabs.map((t) => t.name).join(", ")})` : "") +
        (report.missingTabs.length ? `; mapped tab${report.missingTabs.length === 1 ? "" : "s"} not on the sheet: ${report.missingTabs.join(", ")}` : "") +
        (report.reps.some((r) => r.error) ? `; ${report.reps.filter((r) => r.error).length} tab${report.reps.filter((r) => r.error).length === 1 ? "" : "s"} could not be read` : "") +
        ".";
    db.prepare(`UPDATE tracker_checks SET finished_at = ?, ok = ?, summary = ?, result = ? WHERE id = ?`).run(report.finishedAt, report.error ? 0 : 1, summary, JSON.stringify(report), id);
    running = false;
  }
  return report;
}

/** One retry for a transient Google error (timeout, 5xx) before a tab is given up for this check. */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (first) {
    await new Promise((r) => setTimeout(r, 3000));
    try {
      return await fn();
    } catch {
      throw first;
    }
  }
}

/** Upsert the current mismatches; resolve the ones no longer found for the reps that were compared; a resolved one that returns is alerted again. */
function rememberMismatches(rows: MismatchRow[], at: string, comparedUsers: Set<string>): void {
  const db = getDb();
  const up = db.prepare(`
    INSERT INTO tracker_mismatches (key, user_id, side, first_seen_at, last_seen_at, resolved_at, alerted_at, detail) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)
    ON CONFLICT(key) DO UPDATE SET last_seen_at = excluded.last_seen_at, detail = excluded.detail,
      alerted_at = CASE WHEN tracker_mismatches.resolved_at IS NOT NULL THEN NULL ELSE tracker_mismatches.alerted_at END,
      resolved_at = NULL`);
  const keys = new Set(rows.map((r) => r.key));
  db.exec("BEGIN");
  try {
    for (const r of rows) up.run(r.key, r.userId, r.side, at, at, JSON.stringify(r));
    const open = db.prepare(`SELECT key, user_id FROM tracker_mismatches WHERE resolved_at IS NULL`).all() as { key: string; user_id: string }[];
    const resolve = db.prepare(`UPDATE tracker_mismatches SET resolved_at = ? WHERE key = ?`);
    for (const o of open) if (!keys.has(o.key) && comparedUsers.has(o.user_id)) resolve.run(at, o.key);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function latestTrackerCheck(): { row: TrackerCheckRow; report: TrackerReport | null } | null {
  const row = getDb().prepare(`SELECT id, started_at, finished_at, ok, summary, triggered_by, result FROM tracker_checks WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1`).get() as (TrackerCheckRow & { result: string | null }) | undefined;
  if (!row) return null;
  let report: TrackerReport | null = null;
  try {
    report = row.result ? (JSON.parse(row.result) as TrackerReport) : null;
  } catch {
    report = null;
  }
  const { result: _r, ...rest } = row;
  void _r;
  return { row: rest, report };
}

export function latestTrackerChecks(limit = 8): TrackerCheckRow[] {
  return getDb().prepare(`SELECT id, started_at, finished_at, ok, summary, triggered_by FROM tracker_checks ORDER BY id DESC LIMIT ?`).all(limit) as unknown as TrackerCheckRow[];
}

export interface StoredMismatch {
  key: string;
  user_id: string;
  side: string;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  alerted_at: string | null;
  detail: MismatchRow;
}

/** Open mismatches; `onlyNew` = never carried by an alert email yet. */
export function openMismatches(onlyNew: boolean): StoredMismatch[] {
  const rows = getDb().prepare(`SELECT key, user_id, side, first_seen_at, last_seen_at, resolved_at, alerted_at, detail FROM tracker_mismatches WHERE resolved_at IS NULL${onlyNew ? " AND alerted_at IS NULL" : ""} ORDER BY user_id, side, first_seen_at`).all() as unknown as (Omit<StoredMismatch, "detail"> & { detail: string })[];
  return rows.map((r) => ({ ...r, detail: JSON.parse(r.detail) as MismatchRow }));
}

export function markAlerted(keys: string[], at: string): void {
  const db = getDb();
  const st = db.prepare(`UPDATE tracker_mismatches SET alerted_at = ? WHERE key = ?`);
  db.exec("BEGIN");
  try {
    for (const k of keys) st.run(at, k);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
