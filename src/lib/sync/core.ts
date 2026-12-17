// The core sync: pulls contacts, opportunities, calls, and appointments from
// GHL (read-only) into the local cache every 15 minutes, and turns observed
// changes into EVENTS (assignment changes, milestone entries, won
// transitions). Snapshots and events are kept separate on purpose.
//
// Timestamp rules (brief section 6):
// - A milestone/won event dated from GHL's own lastStageChangeAt /
//   lastStatusChangeAt carries time_basis "ghl_last_*_change".
// - A change we only noticed between two syncs, with no newer GHL timestamp,
//   is dated at the sync time with time_basis "observed".
// - Rows present at the very first successful sync are baseline
//   (is_baseline = 1). Their event_time still comes from GHL, never from the
//   connection date.

import { placementLine, recordPlacements } from "@/lib/marketing/placementSync";
import { conversationsConfig } from "@/lib/conversations";
import type { DatabaseSync } from "node:sqlite";
import { cacheHealth, clearState, finishSyncRun, getDb, getState, markInterruptedRuns, setState, startSyncRun } from "@/lib/db";
import { CORE_PHASES, fmtBytes, lowDiskMessage } from "@/lib/syncStatus";
import { bounceKind } from "@/lib/emailStatus";
import * as ghl from "@/lib/ghl/read";
import { mappingConfig, type MilestoneMapping , trackedMilestones } from "@/lib/mapping-config";
import { adIdsOf, pickAdFieldIds, type AdFieldIds } from "@/lib/sync/adFields";

export const CORE_SYNC_KIND = "core";
/** Calls and appointments are loaded from this instant forward. */
export const HISTORY_START = "2026-01-01T00:00:00.000Z";

export interface PhaseResult {
  phase: string;
  ok: boolean;
  /** Records read this run. Full-read phases: the total. Incremental phases (calls, messages): the window read, overlap included. */
  count: number;
  /** Incremental phases only: records first seen this run; count minus added were re-checked. */
  added?: number;
  /** Set when GHL's export answered with nothing for a window the cache already holds records in (an intermittent empty response). The cursor is held so the next run re-reads the window. Holds the cached count. */
  emptyWindow?: number;
  error?: string;
  warnings: string[];
}

/**
 * One token per phase for the run summary and the server log:
 * "contacts 15273" (full re-read), "calls +3 new (331 re-checked)" (incremental),
 * or the empty-window note. Owner request 2026-10-22: a plain "calls 0" read as
 * "no new calls" when it actually meant the export returned nothing.
 */
export function describePhase(p: PhaseResult): string {
  if (p.emptyWindow !== undefined) return `${p.phase}: GHL returned no records for the window this run (${p.emptyWindow} cached there; re-read next cycle)`;
  if (p.added !== undefined) return `${p.phase} +${p.added} new (${p.count - p.added} re-checked)`;
  return `${p.phase} ${p.count}`;
}

// Next.js bundles the scheduler (instrumentation) and API routes separately,
// so a module-level flag is not shared between them. The lock therefore lives
// in the database: an unfinished core run younger than STALE_MS means running.
const STALE_MS = 30 * 60 * 1000;
// A single run self-stops after this long so a flaky GHL phase can't hang the
// scheduler: the current phase returns what it has (incremental phases keep
// their per-page checkpoint), later phases are skipped, and the run finishes
// as partial, releasing the lock for the next cycle (owner request 2026-10-22).
const RUN_BUDGET_MS = 20 * 60 * 1000;
const DEADLINE_NOTE = "Stopped at the 20-minute run budget; the next cycle resumes where this left off.";
let deadlineAt = 0;
function pastDeadline(): boolean {
  return deadlineAt > 0 && Date.now() > deadlineAt;
}
let running = false;

export function isCoreSyncRunning(): boolean {
  if (running) return true;
  const row = getDb()
    .prepare(`SELECT started_at FROM sync_runs WHERE kind = ? AND finished_at IS NULL ORDER BY id DESC LIMIT 1`)
    .get(CORE_SYNC_KIND) as { started_at: string } | undefined;
  if (!row) return false;
  if (Date.now() - Date.parse(row.started_at) < STALE_MS) return true;
  // A run that never finished (server stopped mid-sync) is closed as failed.
  getDb()
    .prepare(`UPDATE sync_runs SET finished_at = ?, ok = 0, summary = ? WHERE kind = ? AND finished_at IS NULL`)
    .run(new Date().toISOString(), "Abandoned: the server stopped before the sync finished.", CORE_SYNC_KIND);
  return false;
}

function isoOrNull(v: unknown): string | null {
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  }
  if (typeof v === "number" && Number.isFinite(v)) return new Date(v).toISOString();
  return null;
}

function normTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return tags.filter((t): t is string => typeof t === "string").map((t) => t.trim().toLowerCase()).filter(Boolean);
}

function classify(tags: string[] | undefined): "army" | "veteran" | "both" | "untagged" | "unknown" {
  if (!tags) return "unknown";
  const isArmy = mappingConfig.classificationTags.army.some((t) => tags.includes(t));
  const isVet = mappingConfig.classificationTags.veteran.some((t) => tags.includes(t));
  if (isArmy && isVet) return "both";
  if (isArmy) return "army";
  if (isVet) return "veteran";
  return "untagged";
}

function reportingGroupFor(m: MilestoneMapping, contactTags: string[] | undefined): string {
  if (m.reportingGroupBasis === "stage_name") return m.reportingGroup;
  if (m.reportingGroupBasis === "contact_tag") {
    const matches = Object.entries(mappingConfig.reportingGroups)
      .filter(([, g]) => g.program === m.program && g.tag && contactTags?.includes(g.tag))
      .map(([key]) => key);
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) return "ambiguous";
    return "unclassified";
  }
  return "unclassified";
}

/**
 * Re-evaluates the reporting group of every milestone / won event whose
 * stage is a tag-based milestone, from the contact's tags as cached now.
 * Returns how many rows changed. Runs inside its own transaction.
 */
export function refileTagBasedEvents(db: DatabaseSync): number {
  const tagMilestones = trackedMilestones().filter((m) => m.reportingGroupBasis === "contact_tag");
  if (tagMilestones.length === 0) return 0;
  const byStage = new Map(tagMilestones.map((m) => [m.stageId, m]));
  const rows = db
    .prepare(
      `SELECT e.id, e.stage_id, e.reporting_group, c.tags
         FROM milestone_events e JOIN contacts c ON c.id = e.contact_id
        WHERE e.kind IN ('milestone', 'won') AND e.stage_id IN (${tagMilestones.map(() => "?").join(", ")})`,
    )
    .all(...tagMilestones.map((m) => m.stageId)) as { id: number; stage_id: string; reporting_group: string | null; tags: string | null }[];
  const upd = db.prepare(`UPDATE milestone_events SET reporting_group = ? WHERE id = ?`);
  let moved = 0;
  db.exec("BEGIN");
  try {
    for (const e of rows) {
      const m = byStage.get(e.stage_id);
      if (!m) continue;
      const group = reportingGroupFor(m, e.tags ? (JSON.parse(e.tags) as string[]) : undefined);
      if (group !== e.reporting_group) {
        upd.run(group, e.id);
        moved += 1;
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    rollback(db);
    throw err;
  }
  return moved;
}

/**
 * Ends a transaction after a failed write. When the failure was the disk
 * filling up, SQLite has already rolled back and a second ROLLBACK throws
 * "cannot rollback - no transaction is active", which would hide the real
 * error; so this never throws.
 */
function rollback(db: DatabaseSync): void {
  try {
    if (db.isTransaction) db.exec("ROLLBACK");
  } catch {
    // already rolled back by SQLite
  }
}

/** Logs cache size and free disk at the start of a run; records a warning the pages can show. */
function checkDisk(): void {
  const h = cacheHealth();
  console.log(`[sync] disk: cache ${fmtBytes(h.dbBytes + h.walBytes)}, free ${fmtBytes(h.freeBytes)} of ${fmtBytes(h.totalBytes)} at ${h.dir}`);
  const warn = lowDiskMessage(h.freeBytes, h.dir);
  if (warn) {
    console.warn(`[sync] WARNING: ${warn}`);
    setState("disk_warning", warn);
  } else {
    clearState("disk_warning");
  }
}

/**
 * Moves the incremental sync cursors back to `fromIso` so the next automatic
 * sync re-reads calls and/or messages from there (one day earlier, with the
 * usual overlap). Writes only to the local cache's sync_state; GHL is untouched
 * and the re-read upserts by id, so no row is duplicated. Used by the admin
 * re-pull route to recover a window the host skipped. Returns the keys reset.
 */
export function resetIncrementalCursors(fromIso: string, what: { calls: boolean; messages: boolean }): string[] {
  if (Number.isNaN(Date.parse(fromIso))) throw new Error("from must be an ISO-8601 date-time");
  const keys: string[] = [];
  if (what.calls) keys.push("calls_synced_through");
  if (what.messages) keys.push("messages_sms_synced_through", "messages_email_synced_through");
  for (const k of keys) setState(k, fromIso);
  return keys;
}

export async function runCoreSync(): Promise<{ runId: number; ok: boolean; phases: PhaseResult[] }> {
  if (isCoreSyncRunning()) throw new Error("A core sync is already running.");
  running = true;
  deadlineAt = Date.now() + RUN_BUDGET_MS;
  const db = getDb();
  const interrupted = markInterruptedRuns(CORE_SYNC_KIND);
  if (interrupted) console.warn(`[sync] ${interrupted} earlier run(s) never finished (server restarted); marked interrupted.`);
  checkDisk();
  const runId = startSyncRun(CORE_SYNC_KIND);
  const runStart = new Date().toISOString();
  const firstSyncDone = Boolean(getState("first_core_sync_at"));
  const phases: PhaseResult[] = [];

  const PHASES = 10;
  try {
    // One log line per phase so a stalled run can be located from the server log.
    const run = async (label: string, fn: () => Promise<PhaseResult>) => {
      if (pastDeadline()) {
        phases.push({ phase: label, ok: false, count: 0, warnings: [], error: DEADLINE_NOTE });
        console.warn(`[sync] phase ${label}: skipped (past the 20-minute run budget)`);
        return;
      }
      const t0 = Date.now();
      const r = await fn();
      console.log(`[sync] phase ${r.ok ? describePhase(r) : r.phase + ": FAILED " + r.error} (${Math.round((Date.now() - t0) / 1000)}s)`);
      phases.push(r);
    };
    await run("users", () => syncUsers(runStart));
    await run("contacts", () => syncContacts(runStart, firstSyncDone));
    await run("opportunities", () => syncOpportunities(runStart, firstSyncDone));
    await run("calls", () => syncCalls(runStart));
    await run("appointments", () => syncAppointments(runStart));
    // The scorecard's core numbers are complete at this point: record the
    // success now so a long first messages backfill does not keep the
    // dashboard on "never" for half an hour.
    if (CORE_PHASES.every((p) => phases.find((x) => x.phase === p)?.ok)) {
      if (!firstSyncDone) setState("first_core_sync_at", runStart);
      setState("last_core_sync_ok_at", runStart);
    }
    await run("messages", () => syncMessages(runStart));
    await run("conversations", () => syncConversations(runStart));
    await run("workflows", () => syncWorkflows(runStart));
    await run("emailTemplates", () => syncEmailTemplates(runStart));
    await run("emailStatus", () => syncEmailStatus(runStart));
  } finally {
    const okCount = phases.filter((p) => p.ok).length;
    const ok = phases.length === PHASES && okCount === PHASES;
    const summary = ok
      ? `All ${PHASES} phases succeeded (${phases.map(describePhase).join(", ")}).`
      : `${okCount} of ${phases.length} phases succeeded. ` + phases.filter((p) => !p.ok).map((p) => `${p.phase}: ${p.error}`).join("; ");
    finishSyncRun(runId, ok, PHASES, okCount, summary);
    // The scorecard's core numbers need only the five core phases. If those
    // succeeded, the run counts as a successful core sync even when a
    // messaging phase failed (e.g. disk full): the pages show the loaded
    // data plus a plain-English warning instead of "never".
    const coreOk = CORE_PHASES.every((p) => phases.find((x) => x.phase === p)?.ok);
    if (coreOk) {
      if (!firstSyncDone) setState("first_core_sync_at", runStart);
      setState("last_core_sync_ok_at", runStart);
    }
    if (ok) setState("last_core_sync_complete_at", runStart);
    deadlineAt = 0;
    running = false;
  }
  return { runId, ok: phases.every((p) => p.ok), phases };
}

// ---- users (team members, for rep names) ----------------------------------------

async function syncUsers(now: string): Promise<PhaseResult> {
  const db = getDb();
  const res: PhaseResult = { phase: "users", ok: false, count: 0, warnings: [] };
  const up = db.prepare(`
    INSERT INTO users (id, name, email, role, deleted, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, email = excluded.email, role = excluded.role,
      deleted = excluded.deleted, last_seen_at = excluded.last_seen_at`);
  try {
    const r = await ghl.getUsers();
    if (!r.ok) throw new Error(`${r.kind}: ${r.error}`);
    db.exec("BEGIN");
    try {
      for (const u of r.data.users ?? []) {
        const name = (u.name ?? [u.firstName, u.lastName].filter(Boolean).join(" ")).trim() || null;
        up.run(u.id, name, u.email ?? null, [u.roles?.type, u.roles?.role].filter(Boolean).join("/") || null, u.deleted ? 1 : 0, now);
        res.count += 1;
      }
      db.exec("COMMIT");
    } catch (e) {
      rollback(db);
      throw e;
    }
    res.ok = true;
  } catch (e) {
    res.error = (e as Error).message;
  }
  return res;
}

// ---- contacts --------------------------------------------------------------------

/** The ids of the "AD ID" / "Adset ID" / "Campaign ID" contact custom fields: one read-only GET per sync (by name, case-insensitive); the last good answer is kept in sync_state ("ad_field_ids") and reused when the read fails. */
let adFieldCache: AdFieldIds | null = null;
export async function resolveAdFieldIds(): Promise<AdFieldIds> {
  const r = await ghl.getCustomFields("contact");
  if (r.ok) {
    adFieldCache = pickAdFieldIds(r.data.customFields ?? []);
    setState("ad_field_ids", JSON.stringify({ ...adFieldCache, at: new Date().toISOString() }));
    return adFieldCache;
  }
  if (adFieldCache) return adFieldCache;
  const stored = getState("ad_field_ids");
  if (stored) {
    try {
      const j = JSON.parse(stored) as AdFieldIds;
      adFieldCache = { adId: j.adId ?? null, adsetId: j.adsetId ?? null, campaignId: j.campaignId ?? null, missing: j.missing ?? [] };
      return adFieldCache;
    } catch {
      // fall through
    }
  }
  throw new Error(`custom fields: ${r.kind}: ${r.error}`);
}

async function syncContacts(now: string, firstSyncDone: boolean): Promise<PhaseResult> {
  const db = getDb();
  const res: PhaseResult = { phase: "contacts", ok: false, count: 0, warnings: [] };
  const sel = db.prepare(`SELECT assigned_to FROM contacts WHERE id = ?`);
  const up = db.prepare(`
    INSERT INTO contacts (id, name, date_added, date_updated, assigned_to, source, tags, first_seen_at, last_seen_at, email, phone, meta_ad_id, meta_adset_id, meta_campaign_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name, date_added = excluded.date_added, date_updated = excluded.date_updated,
      assigned_to = excluded.assigned_to, source = excluded.source, tags = excluded.tags,
      last_seen_at = excluded.last_seen_at, email = excluded.email, phone = excluded.phone,
      meta_ad_id = excluded.meta_ad_id, meta_adset_id = excluded.meta_adset_id, meta_campaign_id = excluded.meta_campaign_id`);
  const insAssign = db.prepare(`INSERT INTO assignment_events (contact_id, from_user, to_user, observed_at) VALUES (?, ?, ?, ?)`);

  try {
    // The Meta-id custom fields, by name, once per run (one GET). Missing fields are a warning, not a failure: the ids are stored as null.
    let fieldIds: AdFieldIds = { adId: null, adsetId: null, campaignId: null, missing: ["AD ID", "Adset ID", "Campaign ID"] };
    try {
      fieldIds = await resolveAdFieldIds();
      if (fieldIds.missing.length) res.warnings.push(`Contact custom field(s) not found by name: ${fieldIds.missing.join(", ")}; the Meta ids for them stay empty.`);
    } catch (e) {
      res.warnings.push(`Could not read the contact custom fields (${(e as Error).message}); the Meta ad ids stay empty this run.`);
    }
    let cursor: { startAfterId: string; startAfter: number } | undefined;
    for (let page = 0; page < 5000; page++) {
      if (pastDeadline()) { res.error = DEADLINE_NOTE; return res; }
      const r = await ghl.listContacts(cursor);
      if (!r.ok) throw new Error(`${r.kind}: ${r.error}`);
      const contacts = r.data.contacts ?? [];
      db.exec("BEGIN");
      try {
        for (const c of contacts) {
          const assigned = c.assignedTo ? String(c.assignedTo) : null;
          const prev = sel.get(c.id) as { assigned_to: string | null } | undefined;
          if (prev) {
            if (firstSyncDone && (prev.assigned_to ?? null) !== assigned) insAssign.run(c.id, prev.assigned_to, assigned, now);
          } else if (firstSyncDone && assigned) {
            insAssign.run(c.id, null, assigned, now);
          }
          const name = (c.contactName ?? [c.firstName, c.lastName].filter(Boolean).join(" ")).trim() || null;
          const ad = adIdsOf(c.customFields, fieldIds);
          up.run(c.id, name, isoOrNull(c.dateAdded), isoOrNull(c.dateUpdated), assigned, c.source ?? null, JSON.stringify(normTags(c.tags)), now, now, c.email?.trim() || null, c.phone?.trim() || null, ad.adId, ad.adsetId, ad.campaignId);
          res.count += 1;
        }
        db.exec("COMMIT");
      } catch (e) {
        rollback(db);
        throw e;
      }
      const m = r.data.meta;
      if (contacts.length === 0 || !m?.startAfterId || !m.startAfter) break;
      cursor = { startAfterId: m.startAfterId, startAfter: m.startAfter };
    }
    // Account placement for contacts without a usable Meta ad id (decision #111): local pass, logged, shown under Settings › Mapping. A failure here is a warning, never a failed phase.
    try {
      const placed = recordPlacements(new Date(now));
      console.log(`[sync] ${placementLine(placed)}`);
    } catch (e) {
      res.warnings.push(`Placement pass failed (${(e as Error).message}); the Marketing page still places leads at read time.`);
    }
    res.ok = true;
  } catch (e) {
    res.error = (e as Error).message;
  }
  return res;
}

// ---- opportunities + milestone/won events --------------------------------------------

async function syncOpportunities(now: string, firstSyncDone: boolean): Promise<PhaseResult> {
  const db = getDb();
  const res: PhaseResult = { phase: "opportunities", ok: false, count: 0, warnings: [] };
  const sel = db.prepare(
    `SELECT stage_id, status, assigned_to, monetary_value, last_stage_change_at, last_status_change_at FROM opportunities WHERE id = ?`,
  );
  const selTags = db.prepare(`SELECT tags FROM contacts WHERE id = ?`);
  const up = db.prepare(`
    INSERT INTO opportunities (id, contact_id, name, pipeline_id, stage_id, status, monetary_value, assigned_to, source,
      created_at, updated_at, last_stage_change_at, last_status_change_at, first_seen_at, last_seen_at, missing_since)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      contact_id = excluded.contact_id, name = excluded.name, pipeline_id = excluded.pipeline_id,
      stage_id = excluded.stage_id, status = excluded.status, monetary_value = excluded.monetary_value,
      assigned_to = excluded.assigned_to, source = excluded.source, created_at = excluded.created_at,
      updated_at = excluded.updated_at, last_stage_change_at = excluded.last_stage_change_at,
      last_status_change_at = excluded.last_status_change_at, last_seen_at = excluded.last_seen_at,
      missing_since = NULL`);
  const insHist = db.prepare(`
    INSERT INTO opportunity_history (opportunity_id, observed_at, pipeline_id, stage_id, status, assigned_to, monetary_value, change_kind)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const insEvent = db.prepare(`
    INSERT OR IGNORE INTO milestone_events (kind, milestone_key, contact_id, opportunity_id, pipeline_id, stage_id, reporting_group,
      event_time, time_basis, observed_at, assigned_to_at_event, value_at_event, is_baseline)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const milestoneByStage = new Map(trackedMilestones().map((m) => [m.stageId, m]));
  const pipelineIds = mappingConfig.pipelines.map((p) => p.id);
  const isBaseline = firstSyncDone ? 0 : 1;

  try {
    for (const pipelineId of pipelineIds) {
      let cursor: { startAfterId: string; startAfter: string } | undefined;
      for (let page = 0; page < 5000; page++) {
        if (pastDeadline()) { res.error = DEADLINE_NOTE; return res; }
        const r = await ghl.searchOpportunities({ pipelineId, status: "all", limit: 100, startAfterId: cursor?.startAfterId, startAfter: cursor?.startAfter });
        if (!r.ok) throw new Error(`${r.kind}: ${r.error}`);
        const opps = r.data.opportunities ?? [];
        db.exec("BEGIN");
        try {
          for (const o of opps) {
            const value = o.monetaryValue === null || o.monetaryValue === undefined ? null : Number(o.monetaryValue);
            const assigned = o.assignedTo ? String(o.assignedTo) : null;
            const stageAt = isoOrNull(o.lastStageChangeAt);
            const statusAt = isoOrNull(o.lastStatusChangeAt);
            const prev = sel.get(o.id) as
              | { stage_id: string; status: string; assigned_to: string | null; monetary_value: number | null; last_stage_change_at: string | null; last_status_change_at: string | null }
              | undefined;
            up.run(o.id, o.contactId ?? null, o.name ?? null, o.pipelineId, o.pipelineStageId, o.status, value, assigned, o.source ?? null,
              isoOrNull(o.createdAt), isoOrNull(o.updatedAt), stageAt, statusAt, now, now);
            res.count += 1;

            const tagsRow = o.contactId ? (selTags.get(o.contactId) as { tags: string | null } | undefined) : undefined;
            const contactTags = tagsRow?.tags ? (JSON.parse(tagsRow.tags) as string[]) : undefined;
            const milestone = milestoneByStage.get(o.pipelineStageId);

            if (!prev) {
              insHist.run(o.id, now, o.pipelineId, o.pipelineStageId, o.status, assigned, value, "baseline");
              if (milestone) {
                const t = stageAt ?? isoOrNull(o.createdAt);
                insEvent.run("milestone", milestone.key, o.contactId ?? null, o.id, o.pipelineId, o.pipelineStageId, reportingGroupFor(milestone, contactTags),
                  t ?? now, t ? "ghl_last_stage_change" : "observed", now, assigned, value, isBaseline);
              }
              if (o.status === "won") {
                insEvent.run("won", null, o.contactId ?? null, o.id, o.pipelineId, o.pipelineStageId, milestone ? reportingGroupFor(milestone, contactTags) : null,
                  statusAt ?? now, statusAt ? "ghl_last_status_change" : "observed", now, assigned, value, isBaseline);
              }
              continue;
            }

            const changes: string[] = [];
            if (prev.stage_id !== o.pipelineStageId) {
              changes.push("stage");
              if (milestone) {
                const fresh = stageAt && stageAt > (prev.last_stage_change_at ?? "");
                insEvent.run("milestone", milestone.key, o.contactId ?? null, o.id, o.pipelineId, o.pipelineStageId, reportingGroupFor(milestone, contactTags),
                  fresh ? stageAt : now, fresh ? "ghl_last_stage_change" : "observed", now, assigned, value, 0);
              }
            }
            if (prev.status !== o.status) {
              changes.push("status");
              const fresh = statusAt && statusAt > (prev.last_status_change_at ?? "");
              if (o.status === "won") {
                insEvent.run("won", null, o.contactId ?? null, o.id, o.pipelineId, o.pipelineStageId, milestone ? reportingGroupFor(milestone, contactTags) : null,
                  fresh ? statusAt : now, fresh ? "ghl_last_status_change" : "observed", now, assigned, value, 0);
              } else if (prev.status === "won") {
                insEvent.run("won_reversal", null, o.contactId ?? null, o.id, o.pipelineId, o.pipelineStageId, null,
                  fresh ? statusAt : now, fresh ? "ghl_last_status_change" : "observed", now, assigned, value, 0);
              }
            }
            if ((prev.assigned_to ?? null) !== assigned) changes.push("owner");
            if ((prev.monetary_value ?? null) !== value) changes.push("value");
            if (changes.length > 0) {
              insHist.run(o.id, now, o.pipelineId, o.pipelineStageId, o.status, assigned, value, changes.length === 1 ? changes[0] : "multiple");
            }
          }
          db.exec("COMMIT");
        } catch (e) {
          rollback(db);
          throw e;
        }
        const m = r.data.meta;
        if (opps.length === 0 || !m?.startAfterId || m.startAfter === undefined || m.startAfter === null) break;
        cursor = { startAfterId: m.startAfterId, startAfter: String(m.startAfter) };
      }
    }
    // Anything GHL no longer returns is flagged, never deleted.
    db.prepare(`UPDATE opportunities SET missing_since = ? WHERE missing_since IS NULL AND last_seen_at < ?`).run(now, now);

    // Backfill: when a stage is newly added to the tracked list, opportunities
    // already sitting in it have no event yet. Record one baseline event each,
    // dated by GHL's own stage-entry time (never invented). Idempotent.
    const selMissing = db.prepare(`
      SELECT o.id, o.contact_id, o.pipeline_id, o.stage_id, o.assigned_to, o.monetary_value, o.last_stage_change_at, o.created_at
        FROM opportunities o WHERE o.stage_id = ? AND o.missing_since IS NULL
         AND NOT EXISTS (SELECT 1 FROM milestone_events e WHERE e.kind = 'milestone' AND e.milestone_key = ? AND e.opportunity_id = o.id)`);
    let backfilled = 0;
    for (const m of trackedMilestones()) {
      const rows = selMissing.all(m.stageId, m.key) as {
        id: string; contact_id: string | null; pipeline_id: string; stage_id: string; assigned_to: string | null;
        monetary_value: number | null; last_stage_change_at: string | null; created_at: string | null;
      }[];
      for (const o of rows) {
        const tagsRow = o.contact_id ? (selTags.get(o.contact_id) as { tags: string | null } | undefined) : undefined;
        const contactTags = tagsRow?.tags ? (JSON.parse(tagsRow.tags) as string[]) : undefined;
        const t = o.last_stage_change_at ?? o.created_at;
        insEvent.run("milestone", m.key, o.contact_id, o.id, o.pipeline_id, o.stage_id, reportingGroupFor(m, contactTags),
          t ?? now, t ? "ghl_last_stage_change" : "observed", now, o.assigned_to, o.monetary_value, 1);
        backfilled += 1;
      }
    }
    if (backfilled > 0) res.warnings.push(`Backfilled ${backfilled} baseline milestone event(s) for newly tracked stages.`);

    // The reporting group of a tag-based milestone follows the contact's
    // CURRENT tags, not the tags at the moment the event was first seen.
    // Owner report 2026-10-28: a CA 101 submission observed at 8:07 PM was
    // filed "unclassified" because the rep added the fy27 tag the next
    // morning, and nothing ever looked again. Contacts are re-read before
    // opportunities in every run, so re-evaluate every event in a tag-based
    // stage against the tags on file now and re-file the ones that differ
    // (in either direction: a removed tag un-counts too). Idempotent; the
    // number moved goes to the server log and the manual sync route's reply.
    const refiled = refileTagBasedEvents(db);
    if (refiled > 0) console.log(`[sync] re-filed ${refiled} milestone event(s) under the reporting group of the contact's current tags`);
    if (refiled > 0) res.warnings.push(`Re-filed ${refiled} milestone event(s) under the reporting group of the contact's current tags.`);
    res.ok = true;
  } catch (e) {
    res.error = (e as Error).message;
  }
  return res;
}

// ---- calls ---------------------------------------------------------------------------

// ---- messages (SMS + email, read-only export) and the unread-inbound conversation snapshot ----

/** Normalized text used to group outbound sends into templates: lowercase, no URLs/numbers/punctuation, contact-name words removed. */
export function bodyKey(body: string | null | undefined, contactName: string | null | undefined): string | null {
  if (!body) return null;
  const nameWords = new Set((contactName ?? "").toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 1));
  const words = body
    // some emails arrive with their HTML entity-escaped; decode first so the tags below can be removed
    .replace(/&amp;/gi, "&")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .toLowerCase()
    .replace(/https?:\/\/\S+|www\.\S+/g, " ")
    .replace(/[0-9]+/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !nameWords.has(w));
  return words.length === 0 ? null : words.join(" ").slice(0, 400);
}

async function syncMessages(now: string): Promise<PhaseResult> {
  const db = getDb();
  const res: PhaseResult = { phase: "messages", ok: false, count: 0, warnings: [] };
  const up = db.prepare(`
    INSERT INTO messages (id, alt_id, conversation_id, contact_id, direction, channel, message_type, status, date_added, user_id, source, body, body_key, first_seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET status = excluded.status, user_id = excluded.user_id, source = excluded.source, body = excluded.body, body_key = excluded.body_key`);
  const contactName = db.prepare(`SELECT name FROM contacts WHERE id = ?`);
  const exists = db.prepare(`SELECT 1 FROM messages WHERE id = ?`);
  const cachedSince = db.prepare(`SELECT count(*) AS n FROM messages WHERE channel = ? AND date_added >= ?`);
  let firstSeen = 0;
  try {
    for (const channel of ["SMS", "Email"] as const) {
      const key = `messages_${channel.toLowerCase()}_synced_through`;
      const through = getState(key);
      const overlapStart = through ? new Date(Date.parse(through) - 86400000).toISOString() : HISTORY_START;
      const start = overlapStart < HISTORY_START ? HISTORY_START : overlapStart;
      let cursor: string | undefined;
      const countBefore = res.count;
      for (let page = 0; page < 5000; page++) {
        if (pastDeadline()) { res.error = DEADLINE_NOTE; return res; }
        const r = await ghl.exportMessages({ channel, limit: 500, startDate: start, endDate: now, sortBy: "createdAt", sortOrder: "asc", cursor });
        if (!r.ok) throw new Error(`${channel}: ${r.kind}: ${r.error}`);
        const msgs = r.data.messages ?? [];
        let newest: string | null = null;
        db.exec("BEGIN");
        try {
          for (const m of msgs) {
            const added = isoOrNull(m.dateAdded);
            if (!added || !m.conversationId) continue;
            if (!newest || added > newest) newest = added;
            const dir = m.direction === "inbound" ? "inbound" : "outbound";
            const name = m.contactId ? ((contactName.get(m.contactId) as { name: string | null } | undefined)?.name ?? null) : null;
            if (!exists.get(m.id)) firstSeen += 1;
            up.run(m.id, m.altId ?? null, m.conversationId, m.contactId ?? null, dir, channel.toLowerCase(), m.messageType ?? null, m.status ?? null, added,
              m.userId ?? null, m.source ?? null, m.body ?? null, dir === "outbound" ? bodyKey(m.body, name) : null, now);
            res.count += 1;
          }
          db.exec("COMMIT");
        } catch (e) {
          rollback(db);
          throw e;
        }
        if (newest) setState(key, newest);
        console.log(`[sync] messages ${channel} page ${page + 1}: ${msgs.length} rows, through ${newest ?? "n/a"}, total so far ${res.count}`);
        if (msgs.length === 0 || !r.data.nextCursor) break;
        cursor = r.data.nextCursor;
      }
      if (res.count - countBefore === 0 && through) {
        const cached = (cachedSince.get(channel.toLowerCase(), start) as { n: number }).n;
        if (cached > 0) {
          // GHL answered with nothing for a window we know has records: keep the cursor so the next run re-reads it.
          res.emptyWindow = (res.emptyWindow ?? 0) + cached;
          res.warnings.push(`${channel} export returned no records from ${start} although ${cached} are cached for that window; cursor held.`);
          continue;
        }
      }
      setState(key, now);
    }
    res.added = firstSeen;
    res.ok = true;
  } catch (e) {
    res.error = (e as Error).message;
  }
  return res;
}

async function syncConversations(now: string): Promise<PhaseResult> {
  const db = getDb();
  const res: PhaseResult = { phase: "conversations", ok: false, count: 0, warnings: [] };
  const rows: unknown[][] = [];
  try {
    let startAfterDate: number | string | undefined;
    for (let page = 0; page < 500; page++) {
      const r = await ghl.searchConversations({ limit: 100, lastMessageDirection: "inbound", status: "unread", sortBy: "last_message_date", sort: "desc", startAfterDate });
      if (!r.ok) throw new Error(`${r.kind}: ${r.error}`);
      const list = r.data.conversations ?? [];
      for (const c of list) {
        rows.push([
          c.id, c.contactId ?? null, c.assignedTo || null, Number(c.unreadCount ?? 0), c.lastMessageDirection ?? null, isoOrNull(c.lastMessageDate),
          c.lastMessageType ?? null, isoOrNull(c.lastManualMessageDate), c.lastOutboundMessageAction ?? null, c.type ?? null,
          JSON.stringify(normTags(c.tags)), c.lastMessageBody ?? null, now,
        ]);
      }
      const last = list[list.length - 1];
      const token = last?.sort?.[0];
      if (list.length === 0 || token === undefined || token === startAfterDate) break;
      startAfterDate = token;
    }
    // Replace the snapshot only after the whole read succeeded.
    const ins = db.prepare(`INSERT OR REPLACE INTO conversations (id, contact_id, assigned_to, unread_count, last_message_direction, last_message_date, last_message_type,
      last_manual_message_date, last_outbound_action, type, tags, last_message_body, snapshot_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    db.exec("BEGIN");
    try {
      db.exec("DELETE FROM conversations");
      for (const row of rows) ins.run(...(row as (string | number | null)[]));
      db.exec("COMMIT");
    } catch (e) {
      rollback(db);
      throw e;
    }
    setState("conversations_snapshot_at", now);
    res.count = rows.length;
    res.ok = true;
  } catch (e) {
    res.error = (e as Error).message;
  }
  return res;
}

// ---- workflows: names only (read-only) ----

async function syncWorkflows(now: string): Promise<PhaseResult> {
  const db = getDb();
  const res: PhaseResult = { phase: "workflows", ok: false, count: 0, warnings: [] };
  try {
    const r = await ghl.listWorkflows();
    if (!r.ok) throw new Error(`${r.kind}: ${r.error}`);
    const up = db.prepare(`INSERT INTO workflows (id, name, status, seen_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, status = excluded.status, seen_at = excluded.seen_at`);
    db.exec("BEGIN");
    try {
      for (const w of r.data.workflows ?? []) {
        up.run(w.id, w.name, w.status ?? null, now);
        res.count += 1;
      }
      db.prepare(`DELETE FROM workflows WHERE seen_at <> ?`).run(now);
      db.exec("COMMIT");
    } catch (e) {
      rollback(db);
      throw e;
    }
    res.ok = true;
  } catch (e) {
    res.error = (e as Error).message;
  }
  return res;
}

// ---- email builder templates: names, folder path, and rendered preview HTML (read-only) ----

async function syncEmailTemplates(now: string): Promise<PhaseResult> {
  const db = getDb();
  const res: PhaseResult = { phase: "emailTemplates", ok: false, count: 0, warnings: [] };
  try {
    const items: { id: string; name: string; path: string; lastUpdated: string | null; previewUrl: string | null }[] = [];
    const walk = async (parentId: string | undefined, path: string, depth: number) => {
      if (depth > 4) return;
      const r = await ghl.listEmailBuilder(parentId);
      if (!r.ok) throw new Error(`${r.kind}: ${r.error}`);
      for (const b of r.data.builders ?? []) {
        if (b.templateType === "folder") await walk(b.id, `${path}/${b.name.trim()}`, depth + 1);
        else items.push({ id: b.id, name: b.name.trim(), path, lastUpdated: isoOrNull(b.lastUpdated), previewUrl: b.previewUrl ?? null });
      }
    };
    await walk(undefined, "", 0);
    const existing = new Map((db.prepare(`SELECT id, last_updated FROM email_templates`).all() as { id: string; last_updated: string | null }[]).map((r) => [r.id, r.last_updated]));
    const up = db.prepare(`INSERT INTO email_templates (id, name, path, last_updated, html, body_key, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, path = excluded.path, last_updated = excluded.last_updated, html = excluded.html, body_key = excluded.body_key, fetched_at = excluded.fetched_at`);
    const touch = db.prepare(`UPDATE email_templates SET name = ?, path = ? WHERE id = ?`);
    for (const t of items) {
      if (existing.has(t.id) && existing.get(t.id) === t.lastUpdated) {
        touch.run(t.name, t.path, t.id);
        continue;
      }
      let html: string | null = null;
      if (t.previewUrl) {
        try {
          const r = await fetch(t.previewUrl, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
          if (r.ok) {
            const text = await r.text();
            if (text.length <= 2_000_000) html = text;
          } else res.warnings.push(`preview ${t.name}: HTTP ${r.status}`);
        } catch (e) {
          res.warnings.push(`preview ${t.name}: ${(e as Error).message}`);
        }
      }
      up.run(t.id, t.name, t.path, t.lastUpdated, html, html ? bodyKey(html, null) : null, now);
      res.count += 1;
    }
    const ids = new Set(items.map((t) => t.id));
    for (const id of existing.keys()) if (!ids.has(id)) db.prepare(`DELETE FROM email_templates WHERE id = ?`).run(id);
    res.ok = true;
  } catch (e) {
    res.error = (e as Error).message;
  }
  return res;
}

// ---- email engagement status (read-only, one GET per email) --------------------------
//
// Two cursors, both resumable across sync runs:
//   recent pass  — every outbound email sent within lookbackDays, re-read once
//                  per refreshHours (cursor: email_status_recent_cursor, ascending
//                  by date_added; done time: email_status_recent_done_at);
//   backfill     — older emails never read yet, read once and marked final
//                  (cursor: email_status_backfill_cursor, descending by date_added).
// Each run does at most maxPerRun reads so a 15-minute sync stays short.

const CONCURRENCY = 4;

async function syncEmailStatus(now: string): Promise<PhaseResult> {
  const db = getDb();
  const res: PhaseResult = { phase: "emailStatus", ok: false, count: 0, warnings: [] };
  const cfg = conversationsConfig().emailStatus;
  const lookbackIso = new Date(Date.parse(now) - cfg.lookbackDays * 86400000).toISOString();
  const up = db.prepare(`INSERT INTO email_status (id, date_added, status, error, bounce_kind, checked_at, final) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET status = excluded.status, error = excluded.error, bounce_kind = excluded.bounce_kind, checked_at = excluded.checked_at, final = excluded.final`);
  let budget = cfg.maxPerRun;
  let failures = 0;

  const readOne = async (id: string, dateAdded: string, final: boolean): Promise<boolean> => {
    const r = await ghl.getEmailMessage(id);
    if (!r.ok) {
      failures += 1;
      if (failures <= 3) res.warnings.push(`${id}: ${r.kind}: ${r.error}`);
      if (r.kind === "permission") throw new Error(`permission: ${r.error}`);
      return false;
    }
    const e = "emailMessage" in r.data ? r.data.emailMessage : r.data;
    const status = e.status ?? null;
    const error = e.error ?? null;
    up.run(id, dateAdded, status, error, bounceKind(status, error), now, final ? 1 : 0);
    res.count += 1;
    return true;
  };

  try {
    // 1. freeze anything that has aged out of the lookback window
    db.prepare(`UPDATE email_status SET final = 1 WHERE final = 0 AND date_added < ?`).run(lookbackIso);

    // 2. recent pass
    let cursor = getState("email_status_recent_cursor");
    const doneAt = getState("email_status_recent_done_at");
    const due = !doneAt || Date.parse(now) - Date.parse(doneAt) >= cfg.refreshHours * 3600000;
    if (cursor === undefined && due) cursor = lookbackIso;
    if (cursor !== undefined) {
      const sel = db.prepare(`SELECT id, date_added FROM messages WHERE channel = 'email' AND direction = 'outbound' AND date_added >= ? AND date_added > ? ORDER BY date_added ASC LIMIT 200`);
      let processed = 0;
      while (budget > 0) {
        if (pastDeadline()) { res.warnings.push(DEADLINE_NOTE); break; }
        const rows = sel.all(lookbackIso, cursor) as { id: string; date_added: string }[];
        if (rows.length === 0) {
          setState("email_status_recent_done_at", now);
          db.prepare(`DELETE FROM sync_state WHERE key = 'email_status_recent_cursor'`).run();
          cursor = undefined;
          break;
        }
        // GHL answers each single-email read in roughly half a second, so a few run side by side (the HTTP wrapper still paces them)
        for (let b = 0; b < rows.length && budget > 0; b += CONCURRENCY) {
          const batch = rows.slice(b, Math.min(rows.length, b + CONCURRENCY, b + budget));
          await Promise.all(batch.map((row) => readOne(row.id, row.date_added, false)));
          budget -= batch.length;
          processed += batch.length;
          cursor = batch[batch.length - 1].date_added;
        }
        setState("email_status_recent_cursor", cursor);
        if (processed % 1000 === 0) console.log(`[sync] email status recent pass: ${processed} read this run, through ${cursor}`);
      }
      console.log(`[sync] email status recent pass: ${processed} read this run${cursor === undefined ? " (pass complete)" : `, resumes at ${cursor}`}`);
    }

    // 3. backfill older emails once (newest first), marking them final
    if (budget > 0) {
      let back = getState("email_status_backfill_cursor") ?? lookbackIso;
      if (back !== "done") {
        const sel = db.prepare(`SELECT m.id, m.date_added FROM messages m LEFT JOIN email_status s ON s.id = m.id
          WHERE m.channel = 'email' AND m.direction = 'outbound' AND m.date_added < ? AND s.id IS NULL ORDER BY m.date_added DESC LIMIT 200`);
        let processed = 0;
        while (budget > 0) {
          if (pastDeadline()) { res.warnings.push(DEADLINE_NOTE); break; }
          const rows = sel.all(back) as { id: string; date_added: string }[];
          if (rows.length === 0) {
            setState("email_status_backfill_cursor", "done");
            back = "done";
            break;
          }
          for (let b = 0; b < rows.length && budget > 0; b += CONCURRENCY) {
            const batch = rows.slice(b, Math.min(rows.length, b + CONCURRENCY, b + budget));
            await Promise.all(batch.map((row) => readOne(row.id, row.date_added, true)));
            budget -= batch.length;
            processed += batch.length;
            back = batch[batch.length - 1].date_added;
          }
          setState("email_status_backfill_cursor", back);
        }
        console.log(`[sync] email status backfill: ${processed} read this run${back === "done" ? " (backfill complete)" : `, resumes before ${back}`}`);
      }
    }
    if (failures > 0) res.warnings.push(`${failures} emails could not be read this run`);
    res.ok = true;
  } catch (e) {
    res.error = (e as Error).message;
  }
  return res;
}

function isAutomatedCall(messageType: string | undefined, source: string | undefined): boolean {
  if (messageType && /CAMPAIGN|IVR/i.test(messageType)) return true;
  if (source && ["workflow", "campaign", "bulk_actions"].includes(source)) return true;
  return false;
}

async function syncCalls(now: string): Promise<PhaseResult> {
  const db = getDb();
  const res: PhaseResult = { phase: "calls", ok: false, count: 0, warnings: [] };
  const exists = db.prepare(`SELECT 1 FROM calls WHERE id = ?`);
  const cachedSince = db.prepare(`SELECT count(*) AS n FROM calls WHERE date_added >= ?`);
  let firstSeen = 0;
  const up = db.prepare(`
    INSERT INTO calls (id, alt_id, date_added, direction, status, call_status, duration, user_id, contact_id, source, message_type, automated)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      alt_id = excluded.alt_id, status = excluded.status, call_status = excluded.call_status,
      duration = excluded.duration, user_id = excluded.user_id, source = excluded.source,
      message_type = excluded.message_type, automated = excluded.automated`);

  try {
    const through = getState("calls_synced_through");
    // Re-read a one-day overlap so late status/duration updates are captured.
    const overlapStart = through ? new Date(Date.parse(through) - 86400000).toISOString() : HISTORY_START;
    const start = overlapStart < HISTORY_START ? HISTORY_START : overlapStart;
    let cursor: string | undefined;
    for (let page = 0; page < 5000; page++) {
      if (pastDeadline()) { res.error = DEADLINE_NOTE; return res; }
      const r = await ghl.exportMessages({ channel: "Call", limit: 500, startDate: start, endDate: now, sortBy: "createdAt", sortOrder: "asc", cursor });
      if (!r.ok) throw new Error(`${r.kind}: ${r.error}`);
      const msgs = r.data.messages ?? [];
      let newest: string | null = null;
      db.exec("BEGIN");
      try {
        for (const m of msgs) {
          const added = isoOrNull(m.dateAdded);
          if (!added) continue;
          if (!newest || added > newest) newest = added;
          const callStatus = m.meta?.call?.status ?? m.meta?.callStatus ?? m.status ?? null;
          const rawDur = m.meta?.call?.duration ?? m.meta?.callDuration;
          const duration = rawDur === undefined || rawDur === null || rawDur === "" ? null : Math.round(Number(rawDur));
          const altId = (m as { altId?: string }).altId ?? null;
          if (!exists.get(m.id)) firstSeen += 1;
          up.run(m.id, altId, added, m.direction ?? null, m.status ?? null, callStatus, Number.isFinite(duration as number) ? duration : null,
            m.userId ?? null, m.contactId ?? null, m.source ?? null, m.messageType ?? null, isAutomatedCall(m.messageType, m.source) ? 1 : 0);
          res.count += 1;
        }
        db.exec("COMMIT");
      } catch (e) {
        rollback(db);
        throw e;
      }
      // Checkpoint after every page so an interrupted backfill resumes where it stopped.
      if (newest) setState("calls_synced_through", newest);
      if (msgs.length === 0 || !r.data.nextCursor) break;
      cursor = r.data.nextCursor;
    }
    if (res.count === 0 && through) {
      const cached = (cachedSince.get(start) as { n: number }).n;
      if (cached > 0) {
        // GHL answered with nothing for a window we know has records: keep the cursor so the next run re-reads it.
        res.emptyWindow = cached;
        res.warnings.push(`Call export returned no records from ${start} although ${cached} are cached for that window; cursor held.`);
      }
    }
    if (res.emptyWindow === undefined) setState("calls_synced_through", now);
    res.added = firstSeen;
    res.ok = true;
  } catch (e) {
    res.error = (e as Error).message;
  }
  return res;
}

// ---- appointments --------------------------------------------------------------------

async function syncAppointments(now: string): Promise<PhaseResult> {
  const db = getDb();
  const res: PhaseResult = { phase: "appointments", ok: false, count: 0, warnings: [] };
  const selTags = db.prepare(`SELECT tags FROM contacts WHERE id = ?`);
  const up = db.prepare(`
    INSERT INTO appointments (id, calendar_id, contact_id, status, title, assigned_user_id, created_by_user_id, created_by_source,
      start_time, end_time, date_added, date_updated, rescheduled_at, deleted, classification_first, first_seen_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      calendar_id = excluded.calendar_id, contact_id = excluded.contact_id, status = excluded.status, title = excluded.title,
      assigned_user_id = excluded.assigned_user_id, created_by_user_id = excluded.created_by_user_id,
      created_by_source = excluded.created_by_source, start_time = excluded.start_time, end_time = excluded.end_time,
      date_added = excluded.date_added, date_updated = excluded.date_updated, rescheduled_at = excluded.rescheduled_at,
      deleted = excluded.deleted, last_seen_at = excluded.last_seen_at`);

  try {
    const cals = await ghl.getCalendars();
    if (!cals.ok) throw new Error(`${cals.kind}: ${cals.error}`);
    const excluded = new Set(mappingConfig.calendars.excludedCalendarIds);
    const windowStart = Date.parse(HISTORY_START);
    const windowEnd = Date.now() + 365 * 86400000;
    const chunkMs = 92 * 86400000;
    for (const cal of cals.data.calendars) {
      if (excluded.has(cal.id)) continue;
      for (let s = windowStart; s < windowEnd; s += chunkMs) {
        const e = Math.min(s + chunkMs, windowEnd);
        if (pastDeadline()) { res.error = DEADLINE_NOTE; return res; }
        const r = await ghl.getCalendarEvents(cal.id, s, e);
        if (!r.ok) {
          res.warnings.push(`${cal.name}: ${r.error}`);
          if (r.kind === "permission") throw new Error(`${r.kind}: ${r.error}`);
          continue;
        }
        const events = r.data.events ?? [];
        db.exec("BEGIN");
        try {
          for (const ev of events) {
            const tagsRow = ev.contactId ? (selTags.get(ev.contactId) as { tags: string | null } | undefined) : undefined;
            const cls = classify(tagsRow?.tags ? (JSON.parse(tagsRow.tags) as string[]) : undefined);
            up.run(ev.id, ev.calendarId ?? cal.id, ev.contactId ?? null, ev.appointmentStatus ?? null, ev.title?.trim() || null, ev.assignedUserId ?? null,
              ev.createdBy?.userId ?? null, ev.createdBy?.source ?? null, isoOrNull(ev.startTime), isoOrNull(ev.endTime),
              isoOrNull(ev.dateAdded), isoOrNull(ev.dateUpdated), isoOrNull(ev.rescheduledAt), ev.deleted ? 1 : 0, cls, now, now);
            res.count += 1;
          }
          db.exec("COMMIT");
        } catch (err) {
          rollback(db);
          throw err;
        }
      }
    }
    res.ok = true;
  } catch (e) {
    res.error = (e as Error).message;
  }
  return res;
}
