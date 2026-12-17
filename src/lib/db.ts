// Local cache, using the SQLite engine built into Node.js 22.13+ / 24.
// The database file lives in ./data (git-ignored). Nothing here touches GHL.
//
// All timestamps are ISO-8601 UTC strings ("2026-10-11T20:51:19.495Z") so
// that string comparison orders them correctly in SQL.

import { existsSync, mkdirSync, renameSync, statSync, statfsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

let db: DatabaseSync | undefined;

export interface CacheHealth {
  dir: string;
  file: string;
  dbBytes: number;
  walBytes: number;
  freeBytes: number | null;
  totalBytes: number | null;
  /** Result of PRAGMA quick_check when the process opened the file ("ok" when sound). */
  integrity: string;
  integrityCheckedAt: string;
  /** Set when a damaged file was moved aside and a fresh cache started. */
  recoveredFrom?: string;
}

let openInfo: { integrity: string; checkedAt: string; recoveredFrom?: string } = { integrity: "not checked", checkedAt: "" };

function dataDir(): string {
  // DATA_DIR (optional) points at a persistent disk on the host; default is ./data.
  return process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
}

/**
 * Checks an existing cache file before use. SQLite's journal makes an
 * interrupted or disk-full write roll back cleanly, so damage is rare; if
 * quick_check still reports a problem, the file (and its -wal/-shm) is moved
 * aside as cache.corrupt-<time>.sqlite and a fresh cache is created. The
 * cache only ever holds data re-syncable from GHL, so nothing is lost but
 * the event history recorded on this machine, which stays in the moved file.
 */
function checkAndRecover(file: string): void {
  const checkedAt = new Date().toISOString();
  if (!existsSync(file)) {
    openInfo = { integrity: "new file", checkedAt };
    return;
  }
  let integrity = "ok";
  try {
    const probe = new DatabaseSync(file);
    try {
      const rows = probe.prepare("PRAGMA quick_check").all() as { quick_check: string }[];
      integrity = rows.map((r) => r.quick_check).join("; ") || "ok";
    } finally {
      probe.close();
    }
  } catch (e) {
    integrity = (e as Error).message;
  }
  if (integrity === "ok") {
    openInfo = { integrity, checkedAt };
    return;
  }
  const stamp = checkedAt.replace(/[:.]/g, "-");
  const target = file.replace(/\.sqlite$/, `.corrupt-${stamp}.sqlite`);
  for (const suffix of ["", "-wal", "-shm"]) if (existsSync(file + suffix)) renameSync(file + suffix, target + suffix);
  console.error(`[db] cache integrity check failed (${integrity}). Moved the file to ${target} and started a fresh cache; everything re-syncs from GHL.`);
  openInfo = { integrity: `failed: ${integrity}`, checkedAt, recoveredFrom: target };
}

export function getDb(): DatabaseSync {
  if (db) return db;
  const dir = dataDir();
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "cache.sqlite");
  checkAndRecover(file);
  db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 10000;

    -- One row per mapping probe/endpoint result. payload is JSON.
    CREATE TABLE IF NOT EXISTS snapshots (
      key         TEXT PRIMARY KEY,
      label       TEXT NOT NULL,
      fetched_at  TEXT NOT NULL,
      ok          INTEGER NOT NULL,
      status      INTEGER,
      error_kind  TEXT,
      error       TEXT,
      payload     TEXT
    );

    -- One row per sync run so partial failures are visible.
    CREATE TABLE IF NOT EXISTS sync_runs (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      kind         TEXT NOT NULL,
      started_at   TEXT NOT NULL,
      finished_at  TEXT,
      ok           INTEGER,
      probes_total INTEGER,
      probes_ok    INTEGER,
      summary      TEXT
    );

    -- Small key/value store for sync bookkeeping (cursors, first-sync time).
    CREATE TABLE IF NOT EXISTS sync_state (
      key   TEXT PRIMARY KEY,
      value TEXT
    );

    -- Email/phone for contacts shown in a drilldown, fetched on demand from
    -- GHL (GET /contacts/{id}) and kept for 15 minutes. Never bulk-loaded.
    CREATE TABLE IF NOT EXISTS contact_details (
      id          TEXT PRIMARY KEY,
      fetched_at  TEXT NOT NULL,
      ok          INTEGER NOT NULL,
      name        TEXT,
      email       TEXT,
      phone       TEXT,
      error       TEXT
    );

    -- SMS and email messages (read-only export). Bodies stay in this local
    -- cache only and are shown solely inside drilldowns, never on cards.
    CREATE TABLE IF NOT EXISTS messages (
      id              TEXT PRIMARY KEY,
      alt_id          TEXT,
      conversation_id TEXT NOT NULL,
      contact_id      TEXT,
      direction       TEXT NOT NULL,
      channel         TEXT NOT NULL,      -- sms | email
      message_type    TEXT,
      status          TEXT,
      date_added      TEXT NOT NULL,
      user_id         TEXT,
      source          TEXT,               -- workflow | app | campaign | bulk_actions | null
      body            TEXT,
      body_key        TEXT,               -- normalized text used to group sends into templates
      first_seen_at   TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS messages_conv ON messages(conversation_id, date_added);
    CREATE INDEX IF NOT EXISTS messages_date ON messages(date_added);
    CREATE INDEX IF NOT EXISTS messages_dir ON messages(direction, date_added);

    -- Snapshot of unread, inbound-last conversations from GHL's conversation
    -- search, replaced on every sync (feeds the stale-conversations card).
    CREATE TABLE IF NOT EXISTS conversations (
      id                       TEXT PRIMARY KEY,
      contact_id               TEXT,
      assigned_to              TEXT,
      unread_count             INTEGER NOT NULL DEFAULT 0,
      last_message_direction   TEXT,
      last_message_date        TEXT,
      last_message_type        TEXT,
      last_manual_message_date TEXT,
      last_outbound_action     TEXT,
      type                     TEXT,
      tags                     TEXT,
      last_message_body        TEXT,
      snapshot_at              TEXT NOT NULL
    );

    -- Email builder templates (read-only list + rendered preview HTML),
    -- refreshed by the sync when GHL reports a newer lastUpdated.
    -- Engagement status per outbound email, read one email at a time from
    -- GHL's single-email endpoint (the export never updates it). Recent emails
    -- are re-read every few hours; older ones are frozen as final.
    CREATE TABLE IF NOT EXISTS email_status (
      id          TEXT PRIMARY KEY,
      date_added  TEXT NOT NULL,
      status      TEXT,
      error       TEXT,
      bounce_kind TEXT,          -- hard | soft | unknown | null
      checked_at  TEXT NOT NULL,
      final       INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS email_status_date ON email_status(date_added);

    -- Workflow names (read-only list), used to match email templates to workflows by name.
    CREATE TABLE IF NOT EXISTS workflows (
      id        TEXT PRIMARY KEY,
      name      TEXT NOT NULL,
      status    TEXT,
      seen_at   TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_templates (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      path          TEXT,
      last_updated  TEXT,
      html          TEXT,
      body_key      TEXT,
      fetched_at    TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id       TEXT PRIMARY KEY,
      name     TEXT,
      email    TEXT,
      role     TEXT,
      deleted  INTEGER NOT NULL DEFAULT 0,
      last_seen_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id            TEXT PRIMARY KEY,
      name          TEXT,
      date_added    TEXT,
      date_updated  TEXT,
      assigned_to   TEXT,
      source        TEXT,
      tags          TEXT,          -- JSON array of lowercase tag names
      first_seen_at TEXT NOT NULL,
      last_seen_at  TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS contacts_date_added ON contacts(date_added);
    CREATE INDEX IF NOT EXISTS contacts_assigned ON contacts(assigned_to);

    -- Assignment changes observed between syncs (GHL has no assignment history).
    CREATE TABLE IF NOT EXISTS assignment_events (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      contact_id   TEXT NOT NULL,
      from_user    TEXT,
      to_user      TEXT,
      observed_at  TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS assignment_events_time ON assignment_events(observed_at);

    CREATE TABLE IF NOT EXISTS opportunities (
      id                    TEXT PRIMARY KEY,
      contact_id            TEXT,
      name                  TEXT,
      pipeline_id           TEXT NOT NULL,
      stage_id              TEXT NOT NULL,
      status                TEXT NOT NULL,
      monetary_value        REAL,
      assigned_to           TEXT,
      source                TEXT,
      created_at            TEXT,
      updated_at            TEXT,
      last_stage_change_at  TEXT,
      last_status_change_at TEXT,
      first_seen_at         TEXT NOT NULL,
      last_seen_at          TEXT NOT NULL,
      missing_since         TEXT          -- set when GHL stops returning it
    );
    CREATE INDEX IF NOT EXISTS opps_pipeline_stage ON opportunities(pipeline_id, stage_id);
    CREATE INDEX IF NOT EXISTS opps_status ON opportunities(status);
    CREATE INDEX IF NOT EXISTS opps_contact ON opportunities(contact_id);

    -- Every observed change of stage / status / owner / value, plus baseline.
    CREATE TABLE IF NOT EXISTS opportunity_history (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      opportunity_id  TEXT NOT NULL,
      observed_at     TEXT NOT NULL,
      pipeline_id     TEXT NOT NULL,
      stage_id        TEXT NOT NULL,
      status          TEXT NOT NULL,
      assigned_to     TEXT,
      monetary_value  REAL,
      change_kind     TEXT NOT NULL   -- baseline | stage | status | owner | value | multiple
    );
    CREATE INDEX IF NOT EXISTS opp_history_opp ON opportunity_history(opportunity_id);

    -- Milestone achievements and won transitions as EVENTS (not snapshots).
    CREATE TABLE IF NOT EXISTS milestone_events (
      id                   INTEGER PRIMARY KEY AUTOINCREMENT,
      kind                 TEXT NOT NULL,      -- milestone | won | won_reversal
      milestone_key        TEXT,               -- from config for kind=milestone
      contact_id           TEXT,
      opportunity_id       TEXT NOT NULL,
      pipeline_id          TEXT NOT NULL,
      stage_id             TEXT NOT NULL,
      reporting_group      TEXT,               -- FY27 / FS2 / unclassified
      event_time           TEXT NOT NULL,
      time_basis           TEXT NOT NULL,      -- ghl_last_stage_change | ghl_last_status_change | observed
      observed_at          TEXT NOT NULL,
      assigned_to_at_event TEXT,
      value_at_event       REAL,
      is_baseline          INTEGER NOT NULL DEFAULT 0,
      UNIQUE(kind, milestone_key, opportunity_id, event_time)
    );
    CREATE INDEX IF NOT EXISTS milestone_events_time ON milestone_events(kind, event_time);

    CREATE TABLE IF NOT EXISTS calls (
      id            TEXT PRIMARY KEY,
      alt_id        TEXT,
      date_added    TEXT NOT NULL,
      direction     TEXT,
      status        TEXT,
      call_status   TEXT,
      duration      INTEGER,
      user_id       TEXT,
      contact_id    TEXT,
      source        TEXT,
      message_type  TEXT,
      automated     INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS calls_date ON calls(date_added);
    CREATE INDEX IF NOT EXISTS calls_alt ON calls(alt_id);

    CREATE TABLE IF NOT EXISTS appointments (
      id                    TEXT PRIMARY KEY,
      calendar_id           TEXT,
      contact_id            TEXT,
      status                TEXT,
      title                 TEXT,          -- the appointment title as shown on the GHL calendar (added 2026-11-30)
      assigned_user_id      TEXT,
      created_by_user_id    TEXT,
      created_by_source     TEXT,
      start_time            TEXT,
      end_time              TEXT,
      date_added            TEXT,
      date_updated          TEXT,
      rescheduled_at        TEXT,
      deleted               INTEGER NOT NULL DEFAULT 0,
      classification_first  TEXT,          -- army | veteran | both | untagged | unknown at first sight
      first_seen_at         TEXT NOT NULL,
      last_seen_at          TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS appts_added ON appointments(date_added);
    CREATE INDEX IF NOT EXISTS appts_start ON appointments(start_time);

    -- Weekly sales report emails: one row per send attempt. The partial unique
    -- index allows exactly one scheduled row per report week, which is what
    -- makes the Sunday send idempotent across restarts and redeploys.
    CREATE TABLE IF NOT EXISTS weekly_report_sends (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      week_start   TEXT NOT NULL,      -- Monday of the report week, YYYY-MM-DD (America/New_York)
      kind         TEXT NOT NULL,      -- scheduled | test
      recipients   TEXT NOT NULL,      -- comma-separated addresses
      started_at   TEXT NOT NULL,
      finished_at  TEXT,
      ok           INTEGER,            -- NULL = in progress
      attempts     INTEGER NOT NULL DEFAULT 0,
      narrative    INTEGER NOT NULL DEFAULT 0,   -- 1 when the AI narrative was included
      message_id   TEXT,
      error        TEXT,
      triggered_by TEXT                -- scheduler | the admin's email
    );
    CREATE UNIQUE INDEX IF NOT EXISTS weekly_report_scheduled_once ON weekly_report_sends(week_start) WHERE kind = 'scheduled';
    CREATE UNIQUE INDEX IF NOT EXISTS weekly_report_midweek_once ON weekly_report_sends(week_start) WHERE kind = 'midweek';

    -- Rep commission invoices (owner request 2026-10-26): one row per rep and
    -- calendar month once the rep sends it for review. The amount, the
    -- calculation, the line items, and the PDF are frozen at submission.
    -- Lives only in this cache; nothing here touches GHL.
    CREATE TABLE IF NOT EXISTS invoices (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id       TEXT NOT NULL,      -- the rep's GHL user id
      rep_name      TEXT NOT NULL,
      month         TEXT NOT NULL,      -- YYYY-MM, America/New_York calendar month
      status        TEXT NOT NULL,      -- submitted | approved | paid
      number        TEXT,               -- VCN-YYYYMM-<id>
      amount        REAL NOT NULL,
      calc          TEXT NOT NULL,
      plan_key      TEXT NOT NULL,
      lines         TEXT NOT NULL,      -- JSON array of line items
      pdf           BLOB,
      pdf_name      TEXT,
      submitted_at  TEXT NOT NULL,
      submitted_by  TEXT NOT NULL,
      approvals     TEXT NOT NULL DEFAULT '[]',   -- JSON [{ email, at }]
      approved_at   TEXT,
      paid_at       TEXT,
      paid_by       TEXT,
      UNIQUE(user_id, month)
    );
    CREATE TABLE IF NOT EXISTS invoice_events (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id  INTEGER NOT NULL,
      at          TEXT NOT NULL,
      kind        TEXT NOT NULL,        -- submitted | approval | approved | paid | email | email_failed
      actor       TEXT,
      detail      TEXT
    );
    CREATE INDEX IF NOT EXISTS invoice_events_invoice ON invoice_events(invoice_id);

    -- Payroll attendance overrides (owner request 2026-11-24): an admin marks a
    -- working day as approved PTO, sick, holiday, or excused so it is paid
    -- despite too few dials; every change is logged. Lives only in this cache.
    CREATE TABLE IF NOT EXISTS attendance_overrides (
      user_id     TEXT NOT NULL,
      day         TEXT NOT NULL,        -- YYYY-MM-DD, America/New_York
      kind        TEXT NOT NULL,        -- pto | sick | holiday | other
      note        TEXT,
      created_by  TEXT NOT NULL,
      created_at  TEXT NOT NULL,
      PRIMARY KEY (user_id, day)
    );
    -- Payroll invoices (owner request 2026-11-24): one row per rep, type
    -- (base | commission), and period once the rep sends it; lines, totals,
    -- number, and PDF are frozen on sending. legacy = copied from the old
    -- monthly invoice flow (table invoices). Lives only in this cache.
    CREATE TABLE IF NOT EXISTS payroll_invoices (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id       TEXT NOT NULL,
      rep_name      TEXT NOT NULL,
      type          TEXT NOT NULL,      -- base | commission
      period_key    TEXT NOT NULL,      -- YYYY-MM-DD (period start) | YYYY-MM
      period_label  TEXT NOT NULL,
      number        TEXT NOT NULL UNIQUE,
      status        TEXT NOT NULL,      -- submitted | approved | paid
      amount        REAL NOT NULL,
      totals        TEXT NOT NULL,      -- JSON { base, deductions, bounties, commission, total }
      lines         TEXT NOT NULL,      -- JSON array of line items
      summary       TEXT NOT NULL,
      pdf           BLOB,
      pdf_name      TEXT,
      submitted_at  TEXT NOT NULL,
      submitted_by  TEXT NOT NULL,
      approvals     TEXT NOT NULL DEFAULT '[]',
      approved_at   TEXT,
      paid_at       TEXT,
      paid_by       TEXT,
      legacy        INTEGER NOT NULL DEFAULT 0,
      UNIQUE(user_id, type, period_key)
    );
    CREATE TABLE IF NOT EXISTS payroll_invoice_events (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id  INTEGER NOT NULL,
      at          TEXT NOT NULL,
      kind        TEXT NOT NULL,
      actor       TEXT,
      detail      TEXT
    );
    CREATE INDEX IF NOT EXISTS payroll_invoice_events_invoice ON payroll_invoice_events(invoice_id);
    CREATE TABLE IF NOT EXISTS attendance_override_log (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id  TEXT NOT NULL,
      day      TEXT NOT NULL,
      action   TEXT NOT NULL,           -- set | clear
      kind     TEXT,
      note     TEXT,
      actor    TEXT NOT NULL,
      at       TEXT NOT NULL
    );

    -- Google Sheets tracker cross-check (owner request 2026-11-30, decision 94).
    -- Reference only: nothing here changes a dashboard number.
    CREATE TABLE IF NOT EXISTS tracker_checks (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at  TEXT NOT NULL,
      finished_at TEXT,
      ok          INTEGER,            -- NULL = running
      summary     TEXT,
      result      TEXT,               -- JSON TrackerReport
      triggered_by TEXT               -- scheduler | the admin who ran it
    );
    -- Every mismatch ever seen, so the daily alert can report only new ones.
    CREATE TABLE IF NOT EXISTS tracker_mismatches (
      key           TEXT PRIMARY KEY, -- side + rep + identity
      user_id       TEXT NOT NULL,
      side          TEXT NOT NULL,    -- sheet_only | dashboard_only
      first_seen_at TEXT NOT NULL,
      last_seen_at  TEXT NOT NULL,
      resolved_at   TEXT,             -- set when a check no longer finds it
      alerted_at    TEXT,             -- set when an alert email carried it
      detail        TEXT NOT NULL     -- JSON MismatchRow
    );
    CREATE TABLE IF NOT EXISTS tracker_alert_sends (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      day          TEXT NOT NULL,     -- YYYY-MM-DD New York
      kind         TEXT NOT NULL,     -- scheduled | test
      recipients   TEXT NOT NULL,
      started_at   TEXT NOT NULL,
      finished_at  TEXT,
      ok           INTEGER,
      count        INTEGER NOT NULL DEFAULT 0,  -- mismatches in the email (0 = skipped, nothing new)
      message_id   TEXT,
      error        TEXT,
      triggered_by TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS tracker_alert_once ON tracker_alert_sends(day) WHERE kind = 'scheduled';

    -- Meta ads (owner request 2026-12-14; docs/DECISIONS.md #104). Read-only copies of the ad
    -- accounts, their campaigns / ad sets / ads (with the creative's thumbnail) and the daily
    -- insights per object. Nothing here is ever written back to Meta.
    CREATE TABLE IF NOT EXISTS meta_accounts (
      id             TEXT PRIMARY KEY,   -- act_<number>
      name           TEXT,
      currency       TEXT,
      timezone       TEXT,
      account_status INTEGER,
      last_seen_at   TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta_campaigns (
      id               TEXT PRIMARY KEY,
      account_id       TEXT NOT NULL,
      name             TEXT,
      status           TEXT,
      effective_status TEXT,
      objective        TEXT,
      created_time     TEXT,
      updated_time     TEXT,
      daily_budget     REAL,
      lifetime_budget  REAL,
      last_seen_at     TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta_adsets (
      id               TEXT PRIMARY KEY,
      account_id       TEXT NOT NULL,
      campaign_id      TEXT,
      name             TEXT,
      status           TEXT,
      effective_status TEXT,
      daily_budget     REAL,
      lifetime_budget  REAL,
      created_time     TEXT,
      updated_time     TEXT,
      last_seen_at     TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta_ads (
      id               TEXT PRIMARY KEY,
      account_id       TEXT NOT NULL,
      campaign_id      TEXT,
      adset_id         TEXT,
      name             TEXT,
      status           TEXT,
      effective_status TEXT,
      creative_id      TEXT,
      creative_name    TEXT,
      thumbnail_url    TEXT,
      image_url        TEXT,
      title            TEXT,
      body             TEXT,
      created_time     TEXT,
      updated_time     TEXT,
      last_seen_at     TEXT NOT NULL
    );
    -- One row per object per day (Meta's day in the ad account's timezone), per level.
    CREATE TABLE IF NOT EXISTS meta_insights (
      level         TEXT NOT NULL,      -- account | campaign | adset | ad
      object_id     TEXT NOT NULL,
      day           TEXT NOT NULL,      -- YYYY-MM-DD
      account_id    TEXT NOT NULL,
      campaign_id   TEXT,
      adset_id      TEXT,
      ad_id         TEXT,
      spend         REAL NOT NULL DEFAULT 0,
      impressions   INTEGER NOT NULL DEFAULT 0,
      clicks        INTEGER NOT NULL DEFAULT 0,
      link_clicks   INTEGER NOT NULL DEFAULT 0,
      reach         INTEGER NOT NULL DEFAULT 0,
      frequency     REAL,
      leads         INTEGER NOT NULL DEFAULT 0,   -- the configured lead action type (default 'lead' = forms + pixel)
      leads_onsite  INTEGER NOT NULL DEFAULT 0,   -- onsite_conversion.lead_grouped (On-Facebook forms)
      leads_offsite INTEGER NOT NULL DEFAULT 0,   -- offsite_conversion.fb_pixel_lead (website pixel)
      actions       TEXT,                         -- JSON: every action_type and value Meta returned
      fetched_at    TEXT NOT NULL,
      PRIMARY KEY (level, object_id, day)
    );
    CREATE INDEX IF NOT EXISTS meta_insights_day ON meta_insights(level, day);
    CREATE INDEX IF NOT EXISTS meta_insights_campaign ON meta_insights(level, campaign_id, day);
    -- Lead forms the ads' creatives point at (decision #116): what Meta said when the sync read the form (name, status), or the error when the ads token cannot read it.
    CREATE TABLE IF NOT EXISTS meta_lead_forms (
      id         TEXT PRIMARY KEY,
      name       TEXT,
      status     TEXT,
      locale     TEXT,
      error      TEXT,
      checked_at TEXT NOT NULL
    );
  `);
  // Saved CMO chats on the Ask AI page (owner request 2026-12-17; docs/DECISIONS.md #114): one row per chat, scoped to the admin who had it (user_email),
  // the turns and the saved-Q&A actions as JSON. The newest 200 per user are kept. The dashboard's own table; never GHL or Meta.
  db.exec(`
    CREATE TABLE IF NOT EXISTS cmo_chats (
      id           TEXT PRIMARY KEY,
      user_email   TEXT NOT NULL,
      mode         TEXT NOT NULL DEFAULT 'cmo',
      title        TEXT NOT NULL,
      range_key    TEXT,
      range_from   TEXT,
      range_to     TEXT,
      model        TEXT,
      created_at   TEXT NOT NULL,
      updated_at   TEXT NOT NULL,
      turns_json   TEXT NOT NULL,
      actions_json TEXT NOT NULL DEFAULT '[]'
    );
    CREATE INDEX IF NOT EXISTS cmo_chats_user ON cmo_chats(user_email, updated_at);
  `);
  // Marketing targets set by an admin under Settings > Marketing targets (owner request 2026-12-17; docs/DECISIONS.md #110):
  // key = cps | cpw_veteran | cpw_army, value in dollars (NULL = cleared). The dashboard's own table; never GHL or Meta.
  db.exec(`
    CREATE TABLE IF NOT EXISTS marketing_targets (
      key        TEXT PRIMARY KEY,
      value      REAL,
      updated_at TEXT NOT NULL,
      updated_by TEXT
    );
  `);
  // Columns added after the table existed (SQLite has no ADD COLUMN IF NOT EXISTS).
  ensureColumn(db, "contacts", "email", "TEXT");
  ensureColumn(db, "contacts", "phone", "TEXT");
  // Meta ids from the contact custom fields "AD ID", "Adset ID", "Campaign ID" (owner request 2026-12-16; docs/DECISIONS.md #107).
  ensureColumn(db, "contacts", "meta_ad_id", "TEXT");
  ensureColumn(db, "contacts", "meta_adset_id", "TEXT");
  ensureColumn(db, "contacts", "meta_campaign_id", "TEXT");
  // Which rule places a contact without a usable Meta ad id on an ad account, and the account suffix (decision #111); filled by the placement pass after each contacts sync.
  ensureColumn(db, "contacts", "place_rule", "TEXT");
  ensureColumn(db, "contacts", "place_account", "TEXT");
  ensureColumn(db, "appointments", "title", "TEXT");
  // Decision #116: the lead form, call-to-action type and page behind each ad's creative.
  ensureColumn(db, "meta_ads", "lead_form_id", "TEXT");
  ensureColumn(db, "meta_ads", "cta_type", "TEXT");
  ensureColumn(db, "meta_ads", "page_id", "TEXT");
  return db;
}

function ensureColumn(d: DatabaseSync, table: string, column: string, type: string): void {
  const cols = (d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes(column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

export interface SnapshotRow {
  key: string;
  label: string;
  fetched_at: string;
  ok: number;
  status: number | null;
  error_kind: string | null;
  error: string | null;
  payload: string | null;
}

export interface SyncRunRow {
  id: number;
  kind: string;
  started_at: string;
  finished_at: string | null;
  ok: number | null;
  probes_total: number | null;
  probes_ok: number | null;
  summary: string | null;
}

export function upsertSnapshot(row: Omit<SnapshotRow, "payload"> & { payload: unknown }): void {
  getDb()
    .prepare(
      `INSERT INTO snapshots (key, label, fetched_at, ok, status, error_kind, error, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         label = excluded.label, fetched_at = excluded.fetched_at, ok = excluded.ok,
         status = excluded.status, error_kind = excluded.error_kind, error = excluded.error,
         payload = excluded.payload`,
    )
    .run(
      row.key,
      row.label,
      row.fetched_at,
      row.ok,
      row.status,
      row.error_kind,
      row.error,
      row.payload === undefined ? null : JSON.stringify(row.payload),
    );
}

export function readSnapshots(prefix: string): SnapshotRow[] {
  return getDb()
    .prepare(`SELECT * FROM snapshots WHERE key LIKE ? ORDER BY key`)
    .all(`${prefix}%`) as unknown as SnapshotRow[];
}

export function startSyncRun(kind: string): number {
  const res = getDb()
    .prepare(`INSERT INTO sync_runs (kind, started_at) VALUES (?, ?)`)
    .run(kind, new Date().toISOString());
  return Number(res.lastInsertRowid);
}

export function finishSyncRun(
  id: number,
  ok: boolean,
  probesTotal: number,
  probesOk: number,
  summary: string,
): void {
  getDb()
    .prepare(
      `UPDATE sync_runs SET finished_at = ?, ok = ?, probes_total = ?, probes_ok = ?, summary = ? WHERE id = ?`,
    )
    .run(new Date().toISOString(), ok ? 1 : 0, probesTotal, probesOk, summary, id);
}

/** Runs of this kind that never finished (the server stopped mid-sync) are closed as interrupted. */
export function markInterruptedRuns(kind: string): number {
  const r = getDb()
    .prepare(`UPDATE sync_runs SET finished_at = ?, ok = 0, summary = 'Interrupted: the server restarted during this sync.' WHERE kind = ? AND finished_at IS NULL`)
    .run(new Date().toISOString(), kind);
  return Number(r.changes);
}

/** Size of the cache, free space on its disk, and the integrity result from when this process opened it. */
export function cacheHealth(): CacheHealth {
  getDb();
  const dir = dataDir();
  const file = path.join(dir, "cache.sqlite");
  const size = (p: string) => (existsSync(p) ? statSync(p).size : 0);
  let freeBytes: number | null = null;
  let totalBytes: number | null = null;
  try {
    const s = statfsSync(dir);
    freeBytes = Number(s.bavail) * Number(s.bsize);
    totalBytes = Number(s.blocks) * Number(s.bsize);
  } catch {
    // statfs unsupported on this platform: report unavailable rather than guess
  }
  return { dir, file, dbBytes: size(file), walBytes: size(file + "-wal"), freeBytes, totalBytes, integrity: openInfo.integrity, integrityCheckedAt: openInfo.checkedAt, recoveredFrom: openInfo.recoveredFrom };
}

export function latestSyncRuns(kind: string, limit = 5): SyncRunRow[] {
  return getDb()
    .prepare(`SELECT * FROM sync_runs WHERE kind = ? ORDER BY id DESC LIMIT ?`)
    .all(kind, limit) as unknown as SyncRunRow[];
}

export function lastSuccessfulSync(kind: string): SyncRunRow | undefined {
  return getDb()
    .prepare(`SELECT * FROM sync_runs WHERE kind = ? AND ok = 1 ORDER BY id DESC LIMIT 1`)
    .get(kind) as unknown as SyncRunRow | undefined;
}

export interface WeeklyReportSendRow {
  id: number;
  week_start: string;
  kind: string;
  recipients: string;
  started_at: string;
  finished_at: string | null;
  ok: number | null;
  attempts: number;
  narrative: number;
  message_id: string | null;
  error: string | null;
  triggered_by: string | null;
}

/**
 * Claims the scheduled send for a report week. Returns the new row id, or
 * null when a scheduled row for that week already exists (sent, failed, or
 * in progress), so a restart or redeploy can never send the same week twice.
 */
/** scheduled = the Sunday report, midweek = the Wednesday check-in; each has a once-per-week unique index. Tests are never limited. */
export type WeeklyReportSendKind = "scheduled" | "test" | "midweek" | "midweek-test";

export function claimWeeklyReportSend(weekStart: string, kind: WeeklyReportSendKind, recipients: string[], triggeredBy: string): number | null {
  try {
    const res = getDb()
      .prepare(`INSERT INTO weekly_report_sends (week_start, kind, recipients, started_at, triggered_by) VALUES (?, ?, ?, ?, ?)`)
      .run(weekStart, kind, recipients.join(", "), new Date().toISOString(), triggeredBy);
    return Number(res.lastInsertRowid);
  } catch (e) {
    if (/UNIQUE constraint failed/i.test((e as Error).message)) return null;
    throw e;
  }
}

export function finishWeeklyReportSend(id: number, r: { ok: boolean; attempts: number; narrative: boolean; messageId: string | null; error: string | null }): void {
  getDb()
    .prepare(`UPDATE weekly_report_sends SET finished_at = ?, ok = ?, attempts = ?, narrative = ?, message_id = ?, error = ? WHERE id = ?`)
    .run(new Date().toISOString(), r.ok ? 1 : 0, r.attempts, r.narrative ? 1 : 0, r.messageId, r.error, id);
}

/** Sends still marked in progress after the given age are closed as abandoned (the server stopped mid-send). Never re-sent automatically. */
export function abandonStaleWeeklyReportSends(olderThanMs: number): number {
  const cutoff = new Date(Date.now() - olderThanMs).toISOString();
  const r = getDb()
    .prepare(`UPDATE weekly_report_sends SET finished_at = ?, ok = 0, error = 'Abandoned: the server stopped before the send finished. Not re-sent automatically; use the admin preview route to send it by hand.' WHERE ok IS NULL AND started_at < ?`)
    .run(new Date().toISOString(), cutoff);
  return Number(r.changes);
}

/**
 * Proves the once-per-week guard on this host without leaving a trace: inside a transaction that is
 * rolled back, a second scheduled (and a second midweek) row for the same week must be refused.
 */
export function weeklyReportIdempotencyProbe(): { ok: boolean; detail: string } {
  const db = getDb();
  const results: string[] = [];
  let ok = true;
  for (const kind of ["scheduled", "midweek"] as const) {
    db.exec("BEGIN");
    try {
      const ins = db.prepare(`INSERT INTO weekly_report_sends (week_start, kind, recipients, started_at, triggered_by) VALUES ('1970-01-05', ?, 'probe', ?, 'probe')`);
      ins.run(kind, new Date().toISOString());
      let refused = false;
      try {
        ins.run(kind, new Date().toISOString());
      } catch (e) {
        refused = /UNIQUE constraint failed/i.test((e as Error).message);
      }
      results.push(`${kind}: a second row for the same week was ${refused ? "refused by the unique index" : "ACCEPTED (guard missing)"}`);
      if (!refused) ok = false;
    } finally {
      db.exec("ROLLBACK");
    }
  }
  return { ok, detail: results.join("; ") };
}

export function latestWeeklyReportSends(limit = 8): WeeklyReportSendRow[] {
  return getDb().prepare(`SELECT * FROM weekly_report_sends ORDER BY id DESC LIMIT ?`).all(limit) as unknown as WeeklyReportSendRow[];
}

export function getState(key: string): string | undefined {
  const row = getDb().prepare(`SELECT value FROM sync_state WHERE key = ?`).get(key) as { value: string | null } | undefined;
  return row?.value ?? undefined;
}

export function clearState(key: string): void {
  getDb().prepare(`DELETE FROM sync_state WHERE key = ?`).run(key);
}

export function setState(key: string, value: string): void {
  getDb()
    .prepare(`INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
    .run(key, value);
}
