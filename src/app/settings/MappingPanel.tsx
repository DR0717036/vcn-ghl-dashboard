// Mapping: what the connected GHL account actually contains, how the
// brief's labels map onto it, and which endpoints the token may read. The
// first tab of the Settings page since 2026-12-07 (/settings; the old
// /mapping address redirects there). Everything shown comes from the local
// cache; nothing here calls GHL. The Settings page checks who may open it.

import { cacheHealth, getState, lastSuccessfulSync, latestSyncRuns, latestWeeklyReportSends, readSnapshots, type SnapshotRow } from "@/lib/db";
import { nextScheduledInstant, scheduleLabel, weeklyReportConfig } from "@/lib/weeklyReport/config";
import { gmailConfigured } from "@/lib/mailer";
import { CORE_SYNC_KIND } from "@/lib/sync/core";
import { explainSyncSummary, fmtBytes, runningTooLong } from "@/lib/syncStatus";
import { funnelOnlyForStage, mappedTags, mappingConfig, milestoneForStage, semesterDefaults, semesterDefaultsText, semesters, trackedMilestones } from "@/lib/mapping-config";
import { claimedStageSummary, semesterConflicts } from "@/lib/semesters";
import {
  KEY_PREFIX,
  MAPPING_SYNC_KIND,
  type AppointmentsSnapshot,
  type CalendarsSnapshot,
  type CallsSnapshot,
  type ContactsSnapshot,
  type LocationSnapshot,
  type OpportunitiesSnapshot,
  type PipelinesSnapshot,
  type StageCountsSnapshot,
  type TagsSnapshot,
  type UsersSnapshot,
} from "@/lib/sync/mapping";
import RefreshButton from "./RefreshButton";
import { placementSummary } from "@/lib/marketing/placementSync";
import { trackerConfig } from "@/lib/tracker/config";
import { latestTrackerCheck, latestTrackerChecks } from "@/lib/tracker/run";
import { latestTrackerAlertSends, nextAlertAt } from "@/lib/tracker/alerts";
import MetaSyncButton from "./MetaSyncButton";
import { accountLabel, describeMetaEnv, maskAccountId } from "@/lib/meta/env";
import { metaUsage } from "@/lib/meta/http";
import { backfillStateFor, META_SYNC_KIND, metaPausedUntil } from "@/lib/meta/sync";
import { leadFormAdRows, metaAccountsList, metaCounts } from "@/lib/meta/store";
import { accountConfig, groupForAccount, marketingConfig } from "@/lib/marketing/config";

const TZ = mappingConfig.timezone;
const fmtDateTime = new Intl.DateTimeFormat("en-US", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" });
const fmtDate = new Intl.DateTimeFormat("en-US", { timeZone: TZ, dateStyle: "medium" });

function when(iso: string | null | undefined): string {
  if (!iso) return "unavailable";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "unavailable" : fmtDateTime.format(d);
}

function day(iso: string | null | undefined): string {
  if (!iso) return "unavailable";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "unavailable" : fmtDate.format(d);
}

function num(n: number | null | undefined): string {
  return n === null || n === undefined ? "unavailable" : n.toLocaleString("en-US");
}

function pct(part: number, whole: number): string {
  if (!whole) return "n/a";
  return `${Math.round((part / whole) * 100)}%`;
}

interface Snap<T> {
  row?: SnapshotRow;
  data?: T;
}

function pick<T>(rows: SnapshotRow[], key: string): Snap<T> {
  const row = rows.find((r) => r.key === KEY_PREFIX + key);
  if (!row) return {};
  let data: T | undefined;
  if (row.ok && row.payload) {
    try {
      data = JSON.parse(row.payload) as T;
    } catch {
      data = undefined;
    }
  }
  return { row, data };
}

function ProbePill({ row }: { row?: SnapshotRow }) {
  if (!row) return <span className="pill pill-info">not run yet</span>;
  if (row.ok) return <span className="pill pill-ok">OK</span>;
  if (row.error_kind === "permission") return <span className="pill pill-bad">permission denied</span>;
  if (row.error_kind === "skipped") return <span className="pill pill-warn">skipped</span>;
  return <span className="pill pill-bad">failed</span>;
}

function Unavailable({ row, what }: { row?: SnapshotRow; what: string }) {
  if (!row) return <p className="note">{what}: unavailable — no sync has run yet.</p>;
  return (
    <div className="callout callout-bad">
      {what}: unavailable. {row.error_kind === "permission" ? "The private integration token does not have permission to read this. " : ""}
      <span className="mono">{row.error}</span>
    </div>
  );
}

function CountTable({ title, map }: { title: string; map: Record<string, number> }) {
  const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <h3>{title}</h3>
      {entries.length === 0 ? (
        <p className="note">None observed.</p>
      ) : (
        <table>
          <tbody>
            {entries.map(([k, v]) => (
              <tr key={k}>
                <td>{k}</td>
                <td className="num">{num(v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

export default async function MappingPanel() {
  const rows = readSnapshots(KEY_PREFIX);
  const lastOk = lastSuccessfulSync(MAPPING_SYNC_KIND);
  const runs = latestSyncRuns(MAPPING_SYNC_KIND, 1);
  const lastRun = runs[0];
  // Automatic 15-minute sync (core data) and cache health
  const coreRuns = latestSyncRuns(CORE_SYNC_KIND, 6);
  const coreLast = coreRuns[0];
  const coreOkAt = getState("last_core_sync_ok_at");
  const firstCoreAt = getState("first_core_sync_at");
  const coreCompleteAt = getState("last_core_sync_complete_at") ?? lastSuccessfulSync(CORE_SYNC_KIND)?.started_at;
  const health = cacheHealth();
  const diskWarning = getState("disk_warning");
  // Weekly sales report email: schedule and the send log
  const reportCfg = weeklyReportConfig();
  const reportSends = latestWeeklyReportSends(10);
  // Tracker cross-check (config/tracker-sheets.json).
  const trackerCfg = trackerConfig();
  const trackerLatest = latestTrackerCheck();
  const trackerChecks = latestTrackerChecks(6);
  const trackerSends = latestTrackerAlertSends(10);
  const trackerNext = nextAlertAt(new Date());
  // Meta ads sync (config/marketing.json): secrets present (never shown), accounts, history loaded, the run log.
  const metaEnv = describeMetaEnv();
  const metaCfg = marketingConfig();
  const metaRuns = latestSyncRuns(META_SYNC_KIND, 6);
  const metaOkAt = getState("meta:last_ok_at");
  const placement = placementSummary();
  const placeText = (r: { ad: number; page: number; source: number; tag: number; none: number }) => `${num(r.ad)} carry an AD ID · placed by page name ${num(r.page)} · by source / form name ${num(r.source)} · by tag ${num(r.tag)} · unplaced ${num(r.none)}`;
  const metaPaused = metaPausedUntil();
  const metaStats = metaCounts();
  // Decision #116: the lead form behind each live ad's creative (read-only), so the forms the live ads use can be seen.
  const leadFormRows = leadFormAdRows();
  const leadFormIds = new Set(leadFormRows.map((r) => r.formId).filter(Boolean));
  const leadFormsReadable = leadFormRows.filter((r) => r.formName).length;
  const maskId = (id: string | null) => (id ? `…${id.slice(-5)}` : "—");
  // Meta's error names the object id in full; keep the reason, mask the id.
  const formErrorText = (e: string) => (/missing permissions/i.test(e) ? "Meta answers \"missing permissions\" (error 100): the form belongs to the page, and reading it needs a page-level permission" : e.replace(/\d{8,}/g, (m) => `…${m.slice(-5)}`).slice(0, 160));

  const adFields = ((): { missing: string[] } | null => {
    const raw = getState("ad_field_ids");
    if (!raw) return null;
    try {
      const j = JSON.parse(raw) as { missing?: string[] };
      return { missing: Array.isArray(j.missing) ? j.missing : [] };
    } catch {
      return null;
    }
  })();
  const metaAccounts = metaAccountsList().map((a) => ({ ...a, masked: maskAccountId(a.id), backfill: backfillStateFor(a.id), page: accountConfig(a.id, metaCfg), pageCampaign: groupForAccount(a.id, metaCfg)?.label ?? null }));
  const metaUse = metaUsage();
  const reportNow = new Date();
  const nextWeekly = nextScheduledInstant(reportNow, reportCfg).toISOString();
  const nextMidweek = nextScheduledInstant(reportNow, reportCfg.midweek).toISOString();
  const sendKindLabel = (k: string) => (k === "scheduled" ? "Sunday report" : k === "midweek" ? "Midweek check-in" : k === "midweek-test" ? "midweek test" : "test");
  const gmail = gmailConfigured();
  const anthropicKeySet = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const duration = (a: string, b: string | null) => (b ? `${Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 60000))} min` : "running");

  // Decision #117: the Veteran semesters side by side (stages, tags, the defaults in force today) and the contacts carrying markers of two semesters.
  const semList = semesters();
  const semDefaults = semesterDefaults(reportNow);
  const semConflicts = semesterConflicts();
  const claimedStages = claimedStageSummary();
  const semLabel = (key: string | null) => semList.find((s) => s.key === key)?.label ?? key ?? "—";
  const milestoneByKey = (key: string) => trackedMilestones().find((m) => m.key === key);

  const location = pick<LocationSnapshot>(rows, "location");
  const pipelines = pick<PipelinesSnapshot>(rows, "pipelines");
  const users = pick<UsersSnapshot>(rows, "users");
  const tags = pick<TagsSnapshot>(rows, "tags");
  const calendars = pick<CalendarsSnapshot>(rows, "calendars");
  const appts = pick<AppointmentsSnapshot>(rows, "appointments");
  const contacts = pick<ContactsSnapshot>(rows, "contacts");
  const opps = pick<OpportunitiesSnapshot>(rows, "opportunities");
  const stageCounts = pick<StageCountsSnapshot>(rows, "stageCounts");
  const calls = pick<CallsSnapshot>(rows, "calls");

  const liveStage = (pipelineId: string, stageId: string) =>
    pipelines.data?.pipelines.find((p) => p.id === pipelineId)?.stages.find((s) => s.id === stageId);
  const livePipeline = (pipelineId: string) => pipelines.data?.pipelines.find((p) => p.id === pipelineId);
  const stageCount = (stageId: string) => stageCounts.data?.stages.find((s) => s.stageId === stageId);
  const userName = (id: string) => users.data?.users.find((u) => u.id === id)?.name ?? id;
  const liveTagNames = new Set((tags.data?.tags ?? []).map((t) => t.name.trim().toLowerCase()));

  const openItems: string[] = [];
  for (const t of mappedTags()) {
    if (tags.data && !liveTagNames.has(t.tag.toLowerCase())) {
      openItems.push(`The mapped tag "${t.tag}" (${t.use}) does not exist in GHL. Check config/ghl-mapping.json.`);
    }
  }
  for (const m of mappingConfig.milestones) {
    if (m.reportingGroupBasis === "unverified") {
      openItems.push(`${m.label}: the stage name carries no fiscal year, so the ${m.reportingGroup} grouping rule is unverified. Need the field, tag, or rule that says which fiscal year a contact belongs to.`);
    }
  }
  openItems.push("Historical stage changes are not available from the GHL API (only each opportunity's latest stage-change time). Milestone achievements will be tracked from the first dashboard sync forward; earlier stage entries are baseline, not new submissions.");
  if (appts.data && appts.data.fieldPresence.createdBy === 0 && appts.data.totalEvents > 0) {
    openItems.push("Appointments do not expose who created the booking, so \"Booked by\" credit cannot be shown reliably. Rep credit will use the appointment's assigned user, labeled as such.");
  }
  if (calls.data && calls.data.sampled > 0 && calls.data.withUserId < calls.data.sampled) {
    openItems.push(`${calls.data.sampled - calls.data.withUserId} of ${calls.data.sampled} sampled calls have no user attached. Those will sit in an explicit "unattributed" bucket.`);
  }
  if (calls.data && calls.data.sampled > 0 && calls.data.withDuration === 0) {
    openItems.push("The call export carries no call status or duration on the sampled calls. Talk time and answered/no-answer outcomes need another source before they can be reported; until then the call card can show attempts only, labeled as such.");
  }
  if (appts.data && appts.data.totalEvents > 0 && appts.data.fieldPresence.masterEventId === 0) {
    openItems.push("No appointment in the window carries a reschedule link (masterEventId), so a rescheduled appointment cannot be tied to its original booking from this data. The dashboard will disclose that limitation rather than guess.");
  }

  return (
    <>
      <p className="lead">
        What the connected Go High Level account contains, how the dashboard&apos;s labels map onto it, and what the
        read-only token is allowed to see. All times shown in {TZ}.
      </p>

      <div className="status-bar">
        <span>
          <b>Last successful sync:</b> {coreOkAt ? when(coreOkAt) : "never"}
        </span>
        <span>
          <b>Account check (this page):</b> {lastOk ? when(lastOk.finished_at) : "never"}
        </span>
        {lastRun ? (
          <span>
            <b>Last check attempt:</b> {when(lastRun.finished_at ?? lastRun.started_at)}{" "}
            {lastRun.ok === 1 ? (
              <span className="pill pill-ok">complete</span>
            ) : lastRun.ok === 0 ? (
              <span className="pill pill-warn">partial</span>
            ) : (
              <span className="pill pill-info">running</span>
            )}
          </span>
        ) : null}
        <span>
          <b>Account:</b> {location.data?.name ?? "unavailable"}
        </span>
        <span>
          <b>Account timezone:</b> {location.data?.timezone ?? "unavailable"}
          {location.data?.timezone && location.data.timezone !== TZ ? (
            <span className="pill pill-warn" style={{ marginLeft: 6 }}>
              differs from reporting timezone {TZ}
            </span>
          ) : null}
        </span>
        <RefreshButton />
      </div>

      {lastRun && lastRun.ok === 0 ? (
        <div className="callout callout-warn">
          The last account check did not fully succeed: {explainSyncSummary(lastRun.summary)} Sections below that depend on a failed check
          show &quot;unavailable&quot; rather than partial numbers.
        </div>
      ) : null}

      {rows.length === 0 ? (
        <div className="callout callout-info">No sync has run yet. Click &quot;Sync from GHL now&quot; to read the account.</div>
      ) : null}

      {/* ---- Automatic data sync ---- */}
      <section className="card">
        <h2>Automatic data sync</h2>
        <p className="note">
          Runs every 15 minutes on the server (contacts, opportunities, calls, appointments, then messages, conversations, workflows, email
          templates, and email delivery status). The scorecard needs the first five; if a later phase fails, the loaded data still shows with a
          warning.
        </p>
        <div className="status-bar">
          <span>
            <b>Last successful sync (core data):</b> {coreOkAt ? when(coreOkAt) : "never"}
          </span>
          <span>
            <b>Last fully complete sync:</b> {coreCompleteAt ? when(coreCompleteAt) : "never"}
          </span>
          {coreLast ? (
            <span>
              <b>Last attempt:</b> {when(coreLast.started_at)}{" "}
              {coreLast.ok === 1 ? (
                <span className="pill pill-ok">complete</span>
              ) : coreLast.ok === 0 ? (
                <span className="pill pill-warn">{/interrupted/i.test(coreLast.summary ?? "") ? "interrupted" : "partial"}</span>
              ) : runningTooLong(coreLast.started_at, coreLast.ok) ? (
                <span className="pill pill-warn">running over 30 min</span>
              ) : (
                <span className="pill pill-info">running</span>
              )}
            </span>
          ) : null}
        </div>
        {coreLast && coreLast.ok === 0 ? (
          <div className="callout callout-warn">
            <b>The last automatic sync did not finish.</b> {explainSyncSummary(coreLast.summary)}
          </div>
        ) : null}
        {diskWarning ? (
          <div className="callout callout-warn">
            <b>Low disk space.</b> {diskWarning}
          </div>
        ) : null}
        {health.recoveredFrom ? (
          <div className="callout callout-warn">
            <b>The cache file was damaged and replaced.</b> The old file was kept at {health.recoveredFrom}. Everything re-syncs from GHL; event
            history recorded before the replacement is not shown.
          </div>
        ) : null}
        <div className="status-bar">
          <span>
            <b>Cache file:</b> {fmtBytes(health.dbBytes)}
            {health.walBytes > 0 ? ` (+ ${fmtBytes(health.walBytes)} pending writes)` : ""}
          </span>
          <span>
            <b>Free disk:</b> {health.freeBytes === null ? "unavailable" : `${fmtBytes(health.freeBytes)} of ${fmtBytes(health.totalBytes)}`}
          </span>
          <span>
            <b>Integrity check at start:</b> {health.integrity}
          </span>
          <span>
            <b>Location:</b> {health.dir}
          </span>
        </div>
        {coreRuns.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Started</th>
                <th>Duration</th>
                <th>Result</th>
                <th>What happened</th>
              </tr>
            </thead>
            <tbody>
              {coreRuns.map((r) => (
                <tr key={r.id}>
                  <td>{when(r.started_at)}</td>
                  <td>{duration(r.started_at, r.finished_at)}</td>
                  <td>
                    {r.ok === 1 ? <span className="pill pill-ok">complete</span> : r.ok === 0 ? <span className="pill pill-warn">partial</span> : <span className="pill pill-info">running</span>}
                  </td>
                  <td className="note">{r.ok === 1 ? r.summary : r.ok === 0 ? explainSyncSummary(r.summary) : runningTooLong(r.started_at, r.ok) ? "In progress, and running longer than the 20-minute budget — the server looks wedged. It clears on the next deploy or within the hour, then the next cycle resumes." : "In progress."}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="note">No automatic sync has started yet.</p>
        )}
        <p className="note">
          How to read a completed run: users, contacts, opportunities, appointments, conversations, workflows, and email templates are
          re-read in full each run, so their numbers are totals. Calls and messages are read from one day before the previous run onward,
          so they show &quot;+N new&quot; (records first seen this run) and how many were re-checked. &quot;GHL returned no records&quot;
          means the export answered with nothing for a window the cache already has records in; the phase did not fail, the cursor is
          held, and the next run re-reads that window. Runs before 2026-10-22 show a plain count for calls and messages, which was the
          number of records read including the one-day overlap, not the number of new calls.
        </p>
      </section>

      {/* ---- Weekly sales report email ---- */}
      <section className="card">
        <h2>Weekly sales report email</h2>
        <p className="note">
          Two emails built from the same figures as the scorecard and sent by the server scheduler: the Sunday report (a Monday-to-Sunday
          summary with headline numbers, rep leaderboard, month-to-date pace, funnel, pipeline health, four-week trend, flags, and three
          tips) and the Wednesday midweek check-in (the week so far, what it takes to finish the week, compact rep cards, what needs action
          before Friday, two tips). Each report week is sent at most once per email, whatever restarts or redeploys happen; one SMTP
          failure is retried once, then logged here. Settings live in config/weekly-report.json.
        </p>
        <div className="status-bar">
          <span>
            <b>Sunday report:</b> {scheduleLabel(reportCfg)}{" "}
            {reportCfg.enabled ? <span className="pill pill-ok">enabled · next {when(nextWeekly)}</span> : <span className="pill pill-warn">off (enabled: false)</span>}
          </span>
          <span>
            <b>Midweek check-in:</b> {scheduleLabel(reportCfg.midweek)}{" "}
            {reportCfg.midweek.enabled ? <span className="pill pill-ok">enabled · next {when(nextMidweek)}</span> : <span className="pill pill-warn">off (midweek.enabled: false)</span>}
          </span>
          <span>
            <b>Theme:</b> {reportCfg.theme}
          </span>
          <span>
            <b>Recipients:</b> {reportCfg.recipients.length ? reportCfg.recipients.join(", ") : "none configured"}
          </span>
          <span>
            <b>From:</b> {reportCfg.from.address}{" "}
            {gmail.ok ? <span className="pill pill-ok">Gmail credentials set</span> : <span className="pill pill-bad">{gmail.reason}</span>}
          </span>
          <span>
            <b>Narrative:</b> {anthropicKeySet ? <span className="pill pill-ok">ANTHROPIC_API_KEY set</span> : <span className="pill pill-warn">no ANTHROPIC_API_KEY, numbers only</span>}
          </span>
        </div>
        {reportSends.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Report week</th>
                <th>Kind</th>
                <th>Started</th>
                <th>Result</th>
                <th>To</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {reportSends.map((r) => (
                <tr key={r.id}>
                  <td>Week of {day(r.week_start + "T12:00:00")}</td>
                  <td>{r.kind.endsWith("test") ? <span className="pill pill-info">{sendKindLabel(r.kind)}</span> : sendKindLabel(r.kind)}</td>
                  <td>{when(r.started_at)}</td>
                  <td>
                    {r.ok === 1 ? <span className="pill pill-ok">sent</span> : r.ok === 0 ? <span className="pill pill-bad">failed</span> : <span className="pill pill-info">sending</span>}
                  </td>
                  <td>{r.recipients}</td>
                  <td className="note">
                    {r.attempts > 0 ? `${r.attempts} attempt${r.attempts === 1 ? "" : "s"}` : ""}
                    {r.ok === 1 ? ` · narrative ${r.narrative ? "included" : "omitted"}` : ""}
                    {r.error ? ` · ${r.error}` : ""}
                    {r.triggered_by && r.triggered_by !== "scheduler" ? ` · by ${r.triggered_by}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="note">No report has been sent yet.</p>
        )}
      </section>

      {/* ---- Tracker cross-check ---- */}
      <section className="card" id="tracker">
        <h2>Tracker cross-check (Google Sheet)</h2>
        <p className="note">
          After every automatic sync the dashboard reads the team&apos;s enrollment tracker (a Google Sheet published to the web; read as CSV, no
          Google account) and compares each rep&apos;s tab with the submission ledger for the current and the previous month: logged but not
          counted, and counted but not logged, matched on phone, email or name (fuzzy) with dates at most {trackerCfg.dateToleranceDays} days
          apart. Results show on the Rep Performance card &quot;Tracker vs dashboard&quot;. The sheet is reference only: it never changes a
          dashboard number, and nothing is written to the sheet or to GHL. Settings live in config/tracker-sheets.json.
        </p>
        <div className="status-bar">
          <span>
            <b>Sheet:</b>{" "}
            {trackerCfg.publishedUrl ? (
              <a href={trackerCfg.publishedUrl} target="_blank" rel="noreferrer">
                published tracker
              </a>
            ) : (
              "not configured"
            )}{" "}
            {trackerCfg.enabled ? <span className="pill pill-ok">enabled</span> : <span className="pill pill-warn">off (enabled: false)</span>}
          </span>
          <span>
            <b>Tabs compared:</b> {Object.keys(trackerCfg.tabs).join(", ") || "none"}
          </span>
          <span>
            <b>Ignored tabs:</b> {trackerCfg.ignoredTabs.join(", ") || "none"}
          </span>
          <span>
            <b>Last check:</b> {trackerLatest ? when(trackerLatest.row.started_at) : "never"}{" "}
            {trackerLatest ? trackerLatest.row.ok === 1 ? <span className="pill pill-ok">read</span> : <span className="pill pill-bad">failed</span> : null}
          </span>
          <span>
            <b>Daily alert:</b> {trackerCfg.alerts.sendTime.hour}:{String(trackerCfg.alerts.sendTime.minute).padStart(2, "0")} New York{" "}
            {trackerCfg.alerts.enabled ? <span className="pill pill-ok">enabled · next {when(trackerNext.toISOString())}</span> : <span className="pill pill-warn">off (alerts.enabled: false)</span>}
          </span>
          <span>
            <b>Alert recipients:</b> {trackerCfg.alerts.recipients.length ? trackerCfg.alerts.recipients.join(", ") : "none configured"}
          </span>
          <span>
            <b>From:</b> {trackerCfg.alerts.from.address || "not set"} {gmail.ok ? <span className="pill pill-ok">Gmail credentials set</span> : <span className="pill pill-bad">{gmail.reason}</span>}
          </span>
        </div>
        {trackerLatest?.report && trackerLatest.report.unmappedTabs.length > 0 ? (
          <div className="callout callout-warn">
            <b>Tabs that need a decision:</b> {trackerLatest.report.unmappedTabs.map((t) => `"${t.name}"`).join(", ")} — on the sheet but neither mapped to a rep
            nor on the ignore list, so not compared. Add each to <code>tabs</code> (with the rep&apos;s GHL user id) or to <code>ignoredTabs</code>.
          </div>
        ) : null}
        {trackerLatest?.report && trackerLatest.report.missingTabs.length > 0 ? (
          <div className="callout callout-warn">
            <b>Mapped tabs the sheet no longer has:</b> {trackerLatest.report.missingTabs.join(", ")}. Was a tab renamed?
          </div>
        ) : null}
        {trackerLatest?.report && trackerLatest.report.tabs.length > 0 ? (
          <p className="note">
            Tabs found on the sheet: {trackerLatest.report.tabs.map((t) => `${t.name} (gid ${t.gid})`).join(" · ")}
          </p>
        ) : null}
        {trackerChecks.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Checked</th>
                <th>Duration</th>
                <th>Result</th>
                <th>What happened</th>
                <th>Run by</th>
              </tr>
            </thead>
            <tbody>
              {trackerChecks.map((r) => (
                <tr key={r.id}>
                  <td>{when(r.started_at)}</td>
                  <td>{duration(r.started_at, r.finished_at)}</td>
                  <td>{r.ok === 1 ? <span className="pill pill-ok">read</span> : r.ok === 0 ? <span className="pill pill-bad">failed</span> : <span className="pill pill-info">running</span>}</td>
                  <td className="note">{r.summary ?? "In progress."}</td>
                  <td className="note">{r.triggered_by ?? "scheduler"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="note">No check has run yet; the first one follows the next automatic sync.</p>
        )}
        <h3 className="note">Alert emails</h3>
        {trackerSends.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Day</th>
                <th>Kind</th>
                <th>Started</th>
                <th>Result</th>
                <th>To</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {trackerSends.map((r) => (
                <tr key={r.id}>
                  <td>{day(r.day + "T12:00:00")}</td>
                  <td>{r.kind === "test" ? <span className="pill pill-info">test</span> : "scheduled"}</td>
                  <td>{when(r.started_at)}</td>
                  <td>
                    {r.ok === 1 && r.count === 0 ? <span className="pill pill-neutral">skipped</span> : r.ok === 1 ? <span className="pill pill-ok">sent</span> : r.ok === 0 ? <span className="pill pill-bad">failed</span> : <span className="pill pill-info">sending</span>}
                  </td>
                  <td>{r.recipients}</td>
                  <td className="note">
                    {r.count > 0 ? `${r.count} mismatch${r.count === 1 ? "" : "es"}` : ""}
                    {r.error ? `${r.count > 0 ? " · " : ""}${r.error}` : ""}
                    {r.triggered_by && r.triggered_by !== "scheduler" ? ` · by ${r.triggered_by}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="note">No alert has been sent or skipped yet. The first decision is made at the next send time after a check has run that day.</p>
        )}
      </section>

      {/* ---- Endpoint access ---- */}
      <section className="card" id="meta">
        <h2>Meta ads sync (Marketing page)</h2>
        <p className="note">
          Read-only: the dashboard reads the ad accounts&apos; campaigns, ad sets, ads and daily insights every 15 minutes after the GHL sync and never
          writes to Meta. The last {metaCfg.sync.rereadDays} days are re-read each run because Meta revises recent days; history is loaded back
          {" "}{metaCfg.sync.backfillMonths} months (or from the start day set for the account in config/marketing.json) in windows of {metaCfg.sync.backfillWindowDays} days, {metaCfg.sync.backfillWindowsPerRun} windows per run, resuming where it stopped.
          Which Meta campaign belongs to which marketing campaign is config/marketing.json.
        </p>
        <div className="status-bar">
          <span>
            <b>Secrets:</b>{" "}
            {metaEnv.configured ? (
              <span className="pill pill-ok">set (token {metaEnv.tokenLength} characters, {metaEnv.accounts} account{metaEnv.accounts === 1 ? "" : "s"})</span>
            ) : (
              <span className="pill pill-warn">missing: META_ACCESS_TOKEN / META_AD_ACCOUNT_IDS</span>
            )}
          </span>
          <span>
            <b>Last successful run:</b> {when(metaOkAt)}
          </span>
          <span>
            <b>Loaded:</b> {num(metaStats.campaigns)} campaigns, {num(metaStats.adsets)} ad sets, {num(metaStats.ads)} ads, {num(metaStats.insightRows)} daily rows
            {metaStats.earliestDay ? ` (${metaStats.earliestDay} to ${metaStats.latestDay})` : ""}
          </span>
          <span>
            <b>Ad attribution fields (GHL contact custom fields, by name):</b>{" "}
            {adFields === null ? (
              <span className="pill pill-neutral">not looked up yet (next sync)</span>
            ) : adFields.missing.length === 0 ? (
              <span className="pill pill-ok">AD ID, Adset ID, Campaign ID found</span>
            ) : (
              <span className="pill pill-warn">missing: {adFields.missing.join(", ")}</span>
            )}
          </span>
          <span data-placement-at={placement?.at ?? ""} data-placement-month-source={placement?.month.source ?? ""} data-placement-month-tag={placement?.month.tag ?? ""} data-placement-month-none={placement?.month.none ?? ""}>
            <b>Account placement of leads without an AD ID (decision #111, recorded by the contacts sync):</b>{" "}
            {placement ? (
              <>
                this month ({placement.monthKey}): {placeText(placement.month)}; all {num(placement.contacts)} contacts: {placeText(placement.all)}
                {placement.unconnected ? `; ${num(placement.unconnected)} pointed at an account that is not connected (counted as unplaced)` : ""}. Last pass {when(placement.at)}. Rules: the Facebook page named in the contact&apos;s source, then the Zapier source / form name, then the tag (config/marketing.json &quot;placement&quot;). A high &quot;by tag&quot; and a low &quot;by page name&quot; / &quot;by source&quot; means the sources carry no page or form name yet.
              </>
            ) : (
              <span className="pill pill-neutral">not recorded yet (after the next GHL sync)</span>
            )}
          </span>
          {metaPaused ? (
            <span>
              <span className="pill pill-warn">paused</span> until {when(metaPaused)} (Meta rate limit)
            </span>
          ) : null}
          {metaUse.length > 0 ? (
            <span>
              <b>Meta usage:</b> {metaUse.map((u) => `${u.type} ${Math.max(u.callCount, u.totalCputime, u.totalTime)}%`).join(", ")} (of the rate limit, last reply)
            </span>
          ) : null}
        </div>
        {metaEnv.configured ? <MetaSyncButton /> : null}
        {metaAccounts.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Ad account</th>
                <th>Page · default campaign (config/marketing.json)</th>
                <th>Currency · timezone</th>
                <th>History loaded from</th>
                <th>Backfill</th>
              </tr>
            </thead>
            <tbody>
              {metaAccounts.map((a) => (
                <tr key={a.masked}>
                  <td>
                    {accountLabel(a.name, a.id)}{accountLabel(a.name, a.id) !== a.masked ? <span className="note"> ({a.masked})</span> : null}
                  </td>
                  <td>{a.page ? <>{a.page.label} → {a.pageCampaign ?? <span className="pill pill-warn">no default campaign</span>}</> : <span className="pill pill-warn">not in config: campaigns map by name or ad text only</span>}</td>
                  <td>
                    {a.currency ?? "—"} · {a.timezone ?? "—"}
                  </td>
                  <td>{a.backfill?.earliest ?? "not started"}</td>
                  <td>{a.backfill ? (a.backfill.doneAt ? <span className="pill pill-ok">complete</span> : <span className="pill pill-info">in progress, target {a.backfill.target}</span>) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="note">No ad account has been read yet.</p>
        )}
        {metaRuns.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Started</th>
                <th>Duration</th>
                <th>Result</th>
                <th>What happened</th>
              </tr>
            </thead>
            <tbody>
              {metaRuns.map((r) => (
                <tr key={r.id}>
                  <td>{when(r.started_at)}</td>
                  <td>{duration(r.started_at, r.finished_at)}</td>
                  <td>{r.ok === 1 ? <span className="pill pill-ok">complete</span> : r.ok === 0 ? <span className="pill pill-warn">partial</span> : <span className="pill pill-info">running</span>}</td>
                  <td className="note">{r.summary ?? "In progress."}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="note">No Meta sync has run yet.</p>
        )}
        <h3>Lead forms behind the live ads</h3>
        <p className="note" data-lead-form-rows={leadFormRows.length} data-lead-form-ids={leadFormIds.size} data-lead-form-readable={leadFormsReadable}>
          Every ad Meta reports ACTIVE, every ad of an active campaign, and every ad of a campaign named &quot;LG Test…&quot;, with the Facebook lead form its creative points at (the call to action&apos;s lead_gen_form_id, read with the
          ads). The form&apos;s name needs a page-level permission the ads-only token does not have, so the sync tries once a week (GET only) and records Meta&apos;s answer here: {leadFormRows.length ? `${num(leadFormRows.length)} ads, ${num(leadFormIds.size)} distinct form${leadFormIds.size === 1 ? "" : "s"}, ${num(leadFormsReadable)} with a readable name` : "no ad to show yet"}.
          Ids are shown masked (last 5 digits).
        </p>
        {leadFormRows.length ? (
          <table>
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Ad</th>
                <th>Ad status</th>
                <th>Call to action</th>
                <th>Lead form</th>
                <th>Form name (Meta)</th>
                <th>Page</th>
              </tr>
            </thead>
            <tbody>
              {leadFormRows.map((r) => (
                <tr key={r.adId} style={r.campaignName?.startsWith("LG Test") ? { background: "rgba(245, 197, 24, 0.08)" } : undefined} data-lead-form-ad={maskId(r.adId)} data-lead-form-id={maskId(r.formId)}>
                  <td>
                    {r.campaignName ?? "—"}
                    {r.campaignStatus ? <span className="note"> · {r.campaignStatus.toLowerCase().replace(/_/g, " ")}</span> : null}
                  </td>
                  <td>
                    {r.adName ?? "—"} <span className="note">{maskId(r.adId)}</span>
                  </td>
                  <td>{r.adStatus === "ACTIVE" ? <span className="pill pill-ok">active</span> : <span className="pill pill-neutral">{(r.adStatus ?? "unknown").toLowerCase().replace(/_/g, " ")}</span>}</td>
                  <td className="note">{r.ctaType ? r.ctaType.toLowerCase().replace(/_/g, " ") : "—"}</td>
                  <td>{r.formId ? <code>{maskId(r.formId)}</code> : <span className="note">none in the creative</span>}</td>
                  <td className="note">
                    {r.formName ? (
                      <>
                        <b>{r.formName}</b>
                        {r.formStatus ? ` · ${r.formStatus.toLowerCase()}` : ""}
                      </>
                    ) : r.formId ? (
                      r.formError ? `unreadable with the ads-only token: ${formErrorText(r.formError)}` : "not checked yet (next sync)"
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="note">{maskId(r.pageId)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>

      <section className="card">
        <h2>What the token can read</h2>
        <p className="note">
          Each row is one read-only check against GHL. &quot;Permission denied&quot; means the private integration token
          lacks that scope; nothing here tries to write.
        </p>
        <table>
          <thead>
            <tr>
              <th>Check</th>
              <th>Result</th>
              <th>Checked</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.label}</td>
                <td>
                  <ProbePill row={r} />
                </td>
                <td>{when(r.fetched_at)}</td>
                <td className="mono">{r.ok ? (r.status ? `HTTP ${r.status}` : "computed") : r.error}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* ---- Program mapping ---- */}
      <section className="card">
        <h2>Program milestones → pipeline stages</h2>
        <p className="note">
          From <span className="mono">config/ghl-mapping.json</span>. &quot;Currently in stage&quot; is a snapshot of
          opportunities sitting in that stage right now across all statuses. It is not a count of submissions during a
          period; that event-based count starts once milestone tracking is running.
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Dashboard label</th>
                <th>Program</th>
                <th>Pipeline stage (live name)</th>
                <th>Config ↔ live</th>
                <th>Reporting group</th>
                <th className="num">Currently in stage</th>
                <th className="num">…of which status = won</th>
              </tr>
            </thead>
            <tbody>
              {mappingConfig.milestones.map((m) => {
                const live = liveStage(m.pipelineId, m.stageId);
                const sc = stageCount(m.stageId);
                const matches = live ? live.name === m.stageName : undefined;
                return (
                  <tr key={m.key}>
                    <td>
                      <b>{m.label}</b>
                      {m.note ? <div className="note">{m.note}</div> : null}
                    </td>
                    <td>{mappingConfig.programs[m.program].label}</td>
                    <td>
                      {live?.name ?? m.stageName}
                      <div className="mono">{m.stageId}</div>
                    </td>
                    <td>
                      {matches === undefined ? (
                        <span className="pill pill-info">live data unavailable</span>
                      ) : matches ? (
                        <span className="pill pill-ok">matches</span>
                      ) : (
                        <span className="pill pill-bad">stage renamed: config says &quot;{m.stageName}&quot;</span>
                      )}
                      {pipelines.data && !live ? <span className="pill pill-bad">stage not found in GHL</span> : null}
                    </td>
                    <td>
                      {m.reportingGroup}{" "}
                      {m.reportingGroupBasis === "stage_name" ? (
                        <span className="pill pill-ok">from stage name</span>
                      ) : m.reportingGroupBasis === "contact_tag" ? (
                        <span className="pill pill-ok">from contact tag &quot;{m.reportingGroupTag}&quot;</span>
                      ) : (
                        <span className="pill pill-warn">rule unverified</span>
                      )}
                    </td>
                    <td className="num">{sc ? num(sc.totalAll) : "unavailable"}</td>
                    <td className="num">{sc ? num(sc.totalWon) : "unavailable"}</td>
                  </tr>
                );
              })}
              {mappingConfig.funnelOnlyStages.map((s) => {
                const live = liveStage(s.pipelineId, s.stageId);
                const sc = stageCount(s.stageId);
                return (
                  <tr key={s.stageId}>
                    <td>
                      <span className="pill pill-gold">funnel only</span> {s.stageName}
                      {s.note ? <div className="note">{s.note}</div> : null}
                    </td>
                    <td>{mappingConfig.programs[s.program].label}</td>
                    <td>
                      {live?.name ?? s.stageName}
                      <div className="mono">{s.stageId}</div>
                    </td>
                    <td>
                      {live ? (
                        live.name === s.stageName ? (
                          <span className="pill pill-ok">matches</span>
                        ) : (
                          <span className="pill pill-bad">stage renamed</span>
                        )
                      ) : (
                        <span className="pill pill-info">live data unavailable</span>
                      )}
                    </td>
                    <td>{s.reportingGroup}</td>
                    <td className="num">{sc ? num(sc.totalAll) : "unavailable"}</td>
                    <td className="num">{sc ? num(sc.totalWon) : "unavailable"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <h3>Pipeline roles</h3>
        <table>
          <thead>
            <tr>
              <th>Pipeline</th>
              <th>Role</th>
              <th>Used in</th>
            </tr>
          </thead>
          <tbody>
            {(Object.entries(mappingConfig.programs) as [string, { label: string; pipelineId: string; pipelineName: string }][]).map(([key, p]) => (
              <tr key={key}>
                <td>
                  {livePipeline(p.pipelineId)?.name ?? p.pipelineName}
                  <div className="mono">{p.pipelineId}</div>
                </td>
                <td>
                  <span className="pill pill-ok">program: {p.label}</span>
                </td>
                <td>Program scorecard, milestone cards, leaderboard, Entire CRM won total</td>
              </tr>
            ))}
            {mappingConfig.nonProgramPipelines.map((p) => (
              <tr key={p.pipelineId}>
                <td>
                  {livePipeline(p.pipelineId)?.name ?? p.pipelineName}
                  <div className="mono">{p.pipelineId}</div>
                </td>
                <td>
                  <span className="pill pill-warn">not a program pipeline</span>
                </td>
                <td>
                  Entire CRM won total only (labeled). Excluded from Army and Veteran scorecards.
                  {p.decision ? <div className="note">Decision: {p.decision}</div> : null}
                </td>
              </tr>
            ))}
            {pipelines.data?.pipelines
              .filter(
                (lp) =>
                  !Object.values(mappingConfig.programs).some((p) => p.pipelineId === lp.id) &&
                  !mappingConfig.nonProgramPipelines.some((p) => p.pipelineId === lp.id),
              )
              .map((lp) => (
                <tr key={lp.id}>
                  <td>
                    {lp.name}
                    <div className="mono">{lp.id}</div>
                  </td>
                  <td>
                    <span className="pill pill-bad">new pipeline, not in config</span>
                  </td>
                  <td>Needs a decision: program, non-program, or ignore.</td>
                </tr>
              ))}
          </tbody>
        </table>

        <h3>Reporting groups</h3>
        <table>
          <thead>
            <tr>
              <th>Group</th>
              <th>Program</th>
              <th>Label</th>
              <th>Status</th>
              <th>How membership is decided</th>
              <th>Stages</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(mappingConfig.reportingGroups).map(([key, g]) => (
              <tr key={key}>
                <td>
                  <b>{key}</b>
                </td>
                <td>{mappingConfig.programs[g.program].label}</td>
                <td>{g.label}</td>
                <td>
                  <span className={`pill ${g.status === "active" ? "pill-ok" : "pill-info"}`}>{g.status}</span>
                </td>
                <td className="note">{g.basis ?? ""}</td>
                <td>
                  {g.stages
                    ? g.stages.map((s) => s.stageName).join(", ")
                    : mappingConfig.milestones
                        .filter((m) => m.reportingGroup === key)
                        .map((m) => m.stageName)
                        .join(", ") || "(none)"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="note">
          Won rule: {mappingConfig.wonRule} Dollar amounts are labeled &quot;{mappingConfig.valueLabel}&quot;.
        </p>
      </section>

      {/* ---- Veteran semesters (decision #117) ---- */}
      <section className="card" id="semesters" data-semesters={semList.length} data-semester-conflicts={semConflicts.length} data-semester-default-submissions={semDefaults.submissions.key} data-semester-default-outcomes={semDefaults.outcomes.key}>
        <h2>Veteran G.I. Bill semesters</h2>
        <p className="note">
          From <span className="mono">config/ghl-mapping.json</span> (semesters). A submission, acceptance or won belongs to the semester its stage names, never to a date window. {semesterDefaultsText(semDefaults)}
          {semDefaults.through ? " The switch date lives in the config (semesters.defaults.outcomes.through), not in code." : ""}
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Semester</th>
                <th>Default today for</th>
                <th>IAU App Submitted stage</th>
                <th>IAU App Accepted stage</th>
                <th>Enrolled Won stage</th>
                <th>Signed stage (funnel only)</th>
                <th>Tags (informational)</th>
                <th>Applications</th>
              </tr>
            </thead>
            <tbody>
              {semList.map((sem) => {
                const stageCell = (key: string) => {
                  const m = milestoneByKey(key);
                  if (!m) return <span className="pill pill-warn">not configured</span>;
                  const live = liveStage(m.pipelineId, m.stageId);
                  const sc = stageCount(m.stageId);
                  return (
                    <>
                      {live?.name ?? m.stageName}
                      {live ? live.name === m.stageName ? <span className="pill pill-ok">matches</span> : <span className="pill pill-warn">name differs</span> : <span className="pill pill-info">live data unavailable</span>}
                      <div className="note">{sc ? `${num(sc.totalAll)} in stage now` : ""}</div>
                    </>
                  );
                };
                const signed = sem.signedStageId ? liveStage(mappingConfig.programs.veteran.pipelineId, sem.signedStageId) : undefined;
                const role = semDefaults.submissions.key === sem.key && semDefaults.outcomes.key === sem.key ? "every Veteran figure" : semDefaults.submissions.key === sem.key ? "IAU App Submitted" : semDefaults.outcomes.key === sem.key ? `IAU App Accepted and Enrolled / Won${semDefaults.through ? ` (through ${semDefaults.through})` : ""}` : "—";
                return (
                  <tr key={sem.key} data-semester-row={sem.key}>
                    <td>
                      <b>{sem.label}</b>
                      <div className="note">
                        {sem.key} · {sem.short}
                        {sem.conflictGroup ? ` · exclusive group ${sem.conflictGroup}` : ""}
                      </div>
                    </td>
                    <td>{role === "—" ? <span className="note">not a default (selectable in the dropdown)</span> : <span className="pill pill-ok">{role}</span>}</td>
                    <td>{stageCell(sem.submittedKey)}</td>
                    <td>{stageCell(sem.acceptedKey)}</td>
                    <td>{stageCell(sem.wonKey)}</td>
                    <td>{sem.signedStageId ? (signed?.name ?? sem.signedStageId) : <span className="note">none in GHL</span>}</td>
                    <td>
                      {(sem.tags ?? []).length === 0
                        ? <span className="note">none</span>
                        : (sem.tags ?? []).map((t) => (
                            <span key={t} className={`pill ${!tags.data ? "pill-info" : liveTagNames.has(t.toLowerCase()) ? "pill-ok" : "pill-warn"}`} title={!tags.data ? "live tag list unavailable" : liveTagNames.has(t.toLowerCase()) ? "exists in GHL" : "not found in GHL's tag list"}>
                              {t}
                            </span>
                          ))}
                    </td>
                    <td className="note">
                      {sem.submissionsFrom ? `from ${sem.submissionsFrom}` : ""}
                      {sem.submissionsFrom && sem.submissionsClosed ? " · " : ""}
                      {sem.submissionsClosed ? `closed ${sem.submissionsClosed}` : ""}
                      {!sem.submissionsFrom && !sem.submissionsClosed ? "—" : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <h3>Claimed NGT Won stages</h3>
        <p className="note">
          Stages named &quot;Claimed NGT Won &lt;semester&gt;&quot; hold Enrolled / Won contacts NGT has already paid for. A status-won contact sitting in one, or first marked won in one, counts as Enrolled / Won for the semester the name says, on every card, list, bounty and report; a contact that became won in Enrolled Won and was then moved here counts once, at its first won. Matched by the name pattern, so a stage GHL adds later shows up after the next mapping refresh. Won still means opportunity status = won: an open opportunity in a Claimed stage is listed, never counted.
        </p>
        <div className="scroll" data-claimed-stages={claimedStages.length}>
          <table>
            <thead>
              <tr>
                <th>Stage</th>
                <th>Counts for</th>
                <th>In stage now</th>
                <th>Counted here by this rule</th>
                <th>Won in Enrolled Won, then moved here</th>
                <th>Open here (not counted)</th>
              </tr>
            </thead>
            <tbody>
              {claimedStages.length === 0 ? (
                <tr>
                  <td colSpan={6} className="note">
                    No Claimed NGT Won stage in the program pipelines.
                  </td>
                </tr>
              ) : (
                claimedStages.map((c) => {
                  const pipelineId = mappingConfig.pipelines.find((p) => p.name === c.pipelineName)?.id ?? mappingConfig.programs.veteran.pipelineId;
                  const live = liveStage(pipelineId, c.stageId);
                  return (
                    <tr key={c.stageId} data-claimed-stage={c.stageId} data-claimed-for={c.semesterKey ?? c.groupKey ?? ""} data-claimed-won-here={c.wonHere.length}>
                      <td>
                        <b>{c.stageName}</b>
                        {live ? live.name === c.stageName ? <span className="pill pill-ok">matches</span> : <span className="pill pill-warn">name differs</span> : <span className="pill pill-info">live data unavailable</span>}
                        <div className="mono">{c.stageId}</div>
                      </td>
                      <td>
                        {c.semesterKey ? (
                          <>
                            <b>{semLabel(c.semesterKey)}</b>
                            <div className="note">Enrolled / Won · {c.semesterKey}</div>
                          </>
                        ) : c.groupKey ? (
                          <>
                            <b>{c.groupKey}</b>
                            <div className="note">historical group (Won section, close rate); no semester card</div>
                          </>
                        ) : (
                          <span className="pill pill-warn">unmatched: &quot;{c.token}&quot; names no semester</span>
                        )}
                      </td>
                      <td>
                        {num(c.inStage)}
                        <div className="note">
                          {num(c.statusWon)} won · {num(c.open)} open · {num(c.lost)} lost
                        </div>
                      </td>
                      <td>
                        {num(c.wonHere.length)}
                        {c.wonHere.length > 0 ? (
                          <div className="note">
                            {c.wonHere.map((w) => (
                              <div key={w.opportunityId}>
                                {w.ghlUrl ? (
                                  <a href={w.ghlUrl} target="_blank" rel="noreferrer">
                                    {w.name ?? w.opportunityId}
                                  </a>
                                ) : (
                                  (w.name ?? w.opportunityId)
                                )}{" "}
                                · won {when(w.wonAt)}
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        {num(c.wonThenMovedHere)}
                        <div className="note">counted once, at the first won</div>
                      </td>
                      <td>
                        {num(c.openList.length)}
                        {c.openList.length > 0 ? (
                          <div className="note">
                            {c.openList.map((o) => (
                              <div key={o.opportunityId}>
                                {o.ghlUrl ? (
                                  <a href={o.ghlUrl} target="_blank" rel="noreferrer">
                                    {o.name ?? o.opportunityId}
                                  </a>
                                ) : (
                                  (o.name ?? o.opportunityId)
                                )}
                                {o.stageChangedAt ? ` · in stage since ${when(o.stageChangedAt)}` : ""}
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <h3>Contacts with markers of two semesters</h3>
        <p className="note">
          A contact whose opportunity entered (or sits in) a stage of one semester and carries a stage or tag of another. The most recent stage change decides the semester it belongs to; a tag never overrides a stage. Within an exclusive group the other semester&apos;s counts leave the contact out. Fix the markers in GHL if the decision is wrong; nothing here writes to GHL.
        </p>
        {semConflicts.length === 0 ? (
          <p className="note">No contact carries markers of two semesters right now.</p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Contact</th>
                  <th>Markers (newest first)</th>
                  <th>Belongs to</th>
                  <th>Left out of</th>
                </tr>
              </thead>
              <tbody>
                {semConflicts.map((c) => (
                  <tr key={c.who} data-semester-conflict={c.who}>
                    <td>
                      {c.ghlUrl ? (
                        <a href={c.ghlUrl} target="_blank" rel="noreferrer">
                          {c.name ?? c.contactId}
                        </a>
                      ) : (
                        c.name ?? c.who
                      )}
                    </td>
                    <td>
                      {c.markers.map((m, i) => (
                        <div key={i} className="note">
                          {semLabel(m.semesterKey)} · {m.what}
                          {m.at ? ` · ${when(m.at)}` : ""}
                        </div>
                      ))}
                    </td>
                    <td>
                      {c.decision.key ? (
                        <>
                          <b>{semLabel(c.decision.key)}</b>
                          <div className="note">by {c.decision.basis === "stage" ? "most recent stage change" : "tag"}</div>
                        </>
                      ) : (
                        <span className="pill pill-warn">undecided (tags disagree)</span>
                      )}
                    </td>
                    <td>{c.excludedFrom.length > 0 ? c.excludedFrom.map((k) => semLabel(k)).join(", ") : <span className="note">— (not an exclusive pair)</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ---- Pipelines and stages ---- */}
      <section className="card">
        <h2>Pipelines and stages (live)</h2>
        {pipelines.data ? (
          <div className="grid-2">
            {pipelines.data.pipelines.map((p) => (
              <div key={p.id}>
                <h3>
                  {p.name} <span className="note">({p.stages.length} stages)</span>
                </h3>
                <div className="mono">{p.id}</div>
                <table>
                  <tbody>
                    {p.stages.map((s, i) => {
                      const m = milestoneForStage(s.id);
                      const f = funnelOnlyForStage(s.id);
                      return (
                        <tr key={s.id}>
                          <td className="num" style={{ width: 36 }}>
                            {s.position ?? i + 1}
                          </td>
                          <td>
                            {s.name}
                            <div className="mono">{s.id}</div>
                          </td>
                          <td>
                            {m ? <span className="pill pill-ok">{m.label}</span> : null}
                            {f ? <span className="pill pill-gold">funnel only</span> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        ) : (
          <Unavailable row={pipelines.row} what="Pipelines" />
        )}
      </section>

      {/* ---- Users ---- */}
      <section className="card">
        <h2>Users (team members)</h2>
        {users.data ? (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>User ID</th>
              </tr>
            </thead>
            <tbody>
              {users.data.users.map((u) => (
                <tr key={u.id}>
                  <td>{u.name || "(no name)"}</td>
                  <td>{u.email ?? ""}</td>
                  <td>{[u.type, u.role].filter(Boolean).join(" / ")}</td>
                  <td>{u.deleted ? <span className="pill pill-bad">deleted</span> : <span className="pill pill-ok">active</span>}</td>
                  <td className="mono">{u.id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Unavailable row={users.row} what="Users" />
        )}
      </section>

      {/* ---- Mapped tags ---- */}
      <section className="card">
        <h2>Mapped contact tags</h2>
        <p className="note">
          Only tags the dashboard relies on are listed. GHL has {tags.data ? num(tags.data.tags.length) : "an unavailable number of"} tags
          in total. {mappingConfig.classificationTags.rule}
        </p>
        <table>
          <thead>
            <tr>
              <th>Tag</th>
              <th>Used for</th>
              <th>Exists in GHL</th>
            </tr>
          </thead>
          <tbody>
            {mappedTags().map((t) => (
              <tr key={`${t.tag}-${t.use}`}>
                <td>
                  <span className="chip">{t.tag}</span>
                </td>
                <td>{t.use}</td>
                <td>
                  {!tags.data ? (
                    <span className="pill pill-info">unavailable</span>
                  ) : liveTagNames.has(t.tag.toLowerCase()) ? (
                    <span className="pill pill-ok">yes</span>
                  ) : (
                    <span className="pill pill-bad">missing</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {tags.row && !tags.row.ok ? <Unavailable row={tags.row} what="Tags" /> : null}
      </section>

      {/* ---- Calendars + appointments ---- */}
      <section className="card">
        <h2>Calendars and appointment statuses</h2>
        <p className="note">{mappingConfig.calendars.note}</p>
        {calendars.data ? (
          <table>
            <thead>
              <tr>
                <th>Calendar</th>
                <th>Active</th>
                <th>Type</th>
                <th>Team members</th>
                <th className="num">Events in window</th>
              </tr>
            </thead>
            <tbody>
              {calendars.data.calendars.map((c) => (
                <tr key={c.id}>
                  <td>
                    {c.name}
                    <div className="mono">{c.id}</div>
                  </td>
                  <td>{c.isActive === false ? <span className="pill pill-warn">inactive</span> : <span className="pill pill-ok">active</span>}</td>
                  <td>{[c.calendarType, c.eventType].filter(Boolean).join(" / ")}</td>
                  <td className="note">{c.teamMemberIds.map(userName).join(", ")}</td>
                  <td className="num">{num(appts.data?.byCalendar.find((b) => b.id === c.id)?.count ?? null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Unavailable row={calendars.row} what="Calendars" />
        )}

        {appts.data ? (
          <div className="grid-2" style={{ marginTop: 12 }}>
            <div>
              <CountTable title={`Appointment status values in use (${num(appts.data.totalEvents)} events)`} map={appts.data.byStatus} />
              <p className="note">
                Window: {day(appts.data.windowStart)} to {day(appts.data.windowEnd)} (90 days back, 30 forward). &quot;Completed&quot;
                in the dashboard will mean an explicit showed status, never a past start time.
              </p>
              {appts.data.calendarsFailed.length > 0 ? (
                <div className="callout callout-warn">
                  {appts.data.calendarsFailed.length} calendar(s) could not be read:{" "}
                  {appts.data.calendarsFailed.map((c) => `${c.name} (${c.error})`).join("; ")}
                </div>
              ) : null}
            </div>
            <div>
              <h3>Appointment fields present</h3>
              <table>
                <tbody>
                  <tr>
                    <td>Assigned user (host)</td>
                    <td className="num">{pct(appts.data.fieldPresence.assignedUserId, appts.data.totalEvents)}</td>
                  </tr>
                  <tr>
                    <td>Created by (booker)</td>
                    <td className="num">{pct(appts.data.fieldPresence.createdBy, appts.data.totalEvents)}</td>
                  </tr>
                  <tr>
                    <td>Booking timestamp (dateAdded)</td>
                    <td className="num">{pct(appts.data.fieldPresence.dateAdded, appts.data.totalEvents)}</td>
                  </tr>
                  <tr>
                    <td>Linked contact</td>
                    <td className="num">{pct(appts.data.fieldPresence.contactId, appts.data.totalEvents)}</td>
                  </tr>
                  <tr>
                    <td>Reschedule link (masterEventId)</td>
                    <td className="num">{pct(appts.data.fieldPresence.masterEventId, appts.data.totalEvents)}</td>
                  </tr>
                  <tr>
                    <td>Earliest start in window</td>
                    <td className="num">{day(appts.data.earliestStart)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <Unavailable row={appts.row} what="Appointment statuses" />
        )}
      </section>

      {/* ---- Opportunities ---- */}
      <section className="card">
        <h2>Opportunities: totals, value coverage, history</h2>
        <p className="note">
          Totals come from GHL&apos;s own counts. &quot;Sample&quot; columns look at the first 100 opportunities per pipeline to
          see which fields are actually populated. Dollar figures are not shown here; this only checks whether the
          Opportunity Value field is filled in.
        </p>
        {opps.data ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Pipeline</th>
                  <th className="num">All</th>
                  <th className="num">Open</th>
                  <th className="num">Won</th>
                  <th className="num">Lost</th>
                  <th className="num">Abandoned</th>
                  <th className="num">Sample</th>
                  <th className="num">Value &gt; 0</th>
                  <th className="num">Value = 0</th>
                  <th className="num">Value missing</th>
                  <th className="num">Has owner</th>
                  <th className="num">Has stage-change time</th>
                  <th>Earliest created</th>
                </tr>
              </thead>
              <tbody>
                {opps.data.pipelines.map((p) => (
                  <tr key={p.pipelineId}>
                    <td>
                      {p.pipelineName}
                      {p.byStatusError ? <div className="callout callout-bad mono">{p.byStatusError}</div> : null}
                    </td>
                    <td className="num">{num(p.totalAll)}</td>
                    <td className="num">{num(p.byStatus.open)}</td>
                    <td className="num">{num(p.byStatus.won)}</td>
                    <td className="num">{num(p.byStatus.lost)}</td>
                    <td className="num">{num(p.byStatus.abandoned)}</td>
                    <td className="num">{num(p.sampleSize)}</td>
                    <td className="num">{num(p.sample.withValue)}</td>
                    <td className="num">{num(p.sample.zeroValue)}</td>
                    <td className="num">{num(p.sample.missingValue)}</td>
                    <td className="num">{num(p.sample.withAssignedTo)}</td>
                    <td className="num">{num(p.sample.withLastStageChangeAt)}</td>
                    <td>
                      {p.earliestCreatedAt ? day(p.earliestCreatedAt) : <span className="note">unavailable{p.earliestError ? ` (${p.earliestError})` : ""}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Unavailable row={opps.row} what="Opportunity totals" />
        )}
        <p className="note" style={{ marginTop: 10 }}>
          Contacts in account: {contacts.data ? num(contacts.data.total) : "unavailable"}{" "}
          {contacts.row && !contacts.row.ok ? <span className="mono">({contacts.row.error})</span> : null}
        </p>
      </section>

      {/* ---- Calls ---- */}
      <section className="card">
        <h2>Call records: fields in use</h2>
        {calls.data ? (
          <>
            <p className="note">
              {calls.data.dateFilterApplied
                ? `Window: ${day(calls.data.windowStart)} to ${day(calls.data.windowEnd)} (last 30 days).`
                : calls.data.dateFilterNote}{" "}
              GHL reports {calls.data.total !== undefined ? num(calls.data.total) : "an unknown number of"} call records in scope; the
              field checks below use the most recent {num(calls.data.sampled)}.
            </p>
            <div className="grid-2">
              <div>
                <CountTable title="Direction" map={calls.data.byDirection} />
                <CountTable title="Call status (meta.callStatus)" map={calls.data.byCallStatus} />
              </div>
              <div>
                <CountTable title="Message type" map={calls.data.byMessageType} />
                <CountTable title="Source" map={calls.data.bySource} />
                <h3>Attribution and duration</h3>
                <table>
                  <tbody>
                    <tr>
                      <td>Calls with a user attached</td>
                      <td className="num">{pct(calls.data.withUserId, calls.data.sampled)}</td>
                    </tr>
                    <tr>
                      <td>Calls with a duration &gt; 0</td>
                      <td className="num">{pct(calls.data.withDuration, calls.data.sampled)}</td>
                    </tr>
                  </tbody>
                </table>
                <p className="note">
                  Talk time will count only calls whose status is a human answer. Voicemail and automated call types stay
                  out of the human-rep numbers.
                </p>
              </div>
            </div>
          </>
        ) : (
          <Unavailable row={calls.row} what="Call records" />
        )}
      </section>

      {/* ---- History coverage + open items ---- */}
      <section className="card">
        <h2>History coverage and open items</h2>
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Available from</th>
              <th>Basis</th>
            </tr>
          </thead>
          <tbody>
            {opps.data?.pipelines.map((p) => (
              <tr key={p.pipelineId}>
                <td>Opportunities: {p.pipelineName}</td>
                <td>{p.earliestCreatedAt ? day(p.earliestCreatedAt) : "unavailable"}</td>
                <td className="note">Opportunity created date. Stage-change history before the first dashboard sync is not available.</td>
              </tr>
            ))}
            <tr>
              <td>Milestone achievements (event-based)</td>
              <td>{firstCoreAt ? day(firstCoreAt) : "not started"}</td>
              <td className="note">Recorded by the automatic data sync. Reliable activity tracking begins at the first automatic sync.</td>
            </tr>
            <tr>
              <td>Appointments</td>
              <td>{appts.data ? `at least ${day(appts.data.earliestStart)} (checked 90 days back)` : "unavailable"}</td>
              <td className="note">Calendar events by start time; a wider check comes with the appointments sync.</td>
            </tr>
            <tr>
              <td>Calls</td>
              <td>{calls.data ? `at least ${day(calls.data.earliest)} (checked 30 days back)` : "unavailable"}</td>
              <td className="note">Message export by created time.</td>
            </tr>
          </tbody>
        </table>
        <h3>Open items needing a decision or more evidence</h3>
        <ul className="plain">
          {openItems.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>
    </>
  );
}
