// Starts the server-side schedulers when the Node.js server boots: the
// 15-minute core sync and the one-minute check for the weekly report email
// (which only sends when config/weekly-report.json is enabled and the
// week's send time has arrived). Next.js calls register() once per server
// start. The globalThis guard keeps a dev-mode reload from stacking a second
// interval.

const INTERVAL_MS = 15 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 5 * 1000;
const REPORT_CHECK_MS = 60 * 1000;

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const g = globalThis as { __vcnSchedulerStarted?: boolean };
  if (g.__vcnSchedulerStarted) return;
  g.__vcnSchedulerStarted = true;

  const { runCoreSync, isCoreSyncRunning } = await import("@/lib/sync/core");
  const { runTrackerCheck, isTrackerRunning } = await import("@/lib/tracker/run");
  const { runMetaSync, isMetaSyncRunning } = await import("@/lib/meta/sync");
  const { metaConfigured } = await import("@/lib/meta/env");
  const tick = async () => {
    if (isCoreSyncRunning()) return;
    try {
      const r = await runCoreSync();
      console.log(`[sync] core sync ${r.ok ? "complete" : "finished with problems"}: ${r.phases.map((p) => `${p.phase}=${p.ok ? p.count : "FAILED"}`).join(" ")}`);
    } catch (e) {
      console.error("[sync] core sync failed:", (e as Error).message);
    }
    // The Google Sheets tracker cross-check (config/tracker-sheets.json), after the data it compares against is fresh.
    // Outside the sync's phases on purpose: a Google outage must never mark a sync as partial.
    if (!isTrackerRunning()) {
      try {
        const t = await runTrackerCheck("scheduler");
        console.log(`[tracker] ${t.error ? "check failed: " + t.error : `checked ${t.reps.length} tabs: ${t.totals.matched} matched, ${t.totals.sheetOnly} logged-not-counted, ${t.totals.dashboardOnly} counted-not-logged`}`);
      } catch (e) {
        console.error("[tracker] check failed:", (e as Error).message);
      }
    }
    // The Meta ads sync (config/marketing.json), read-only, after the GHL data it is compared with is fresh.
    // Outside the core sync's phases on purpose: a Meta problem must never mark a GHL sync as partial.
    if (metaConfigured() && !isMetaSyncRunning()) {
      try {
        const m = await runMetaSync("scheduler");
        console.log(`[meta] ${m.skipped ? "skipped: " + m.skipped : (m.ok ? "sync complete" : "sync finished with problems") + ": " + m.summary}`);
      } catch (e) {
        console.error("[meta] sync failed:", (e as Error).message);
      }
    }
  };
  setTimeout(tick, FIRST_RUN_DELAY_MS);
  setInterval(tick, INTERVAL_MS);

  const { maybeSendScheduledReport } = await import("@/lib/weeklyReport/send");
  const reportTick = () => maybeSendScheduledReport(new Date()).catch((e: Error) => console.error("[weekly-report] tick failed:", e.message));
  setTimeout(reportTick, FIRST_RUN_DELAY_MS + 10_000);
  setInterval(reportTick, REPORT_CHECK_MS);

  // The payroll "invoices due" summary, once a month on the configured day (config/payroll.json monthlySummary).
  // Skipped entirely while INVOICES_ENABLED is off (src/lib/features.ts): no payroll email leaves the server before the rollout.
  const { maybeSendMonthlySummary } = await import("@/lib/payroll/admin");
  const { invoicesEnabled } = await import("@/lib/features");
  const summaryTick = () => (invoicesEnabled() ? maybeSendMonthlySummary(new Date()) : Promise.resolve()).catch((e: Error) => console.error("[payroll] summary tick failed:", e.message));
  setTimeout(summaryTick, FIRST_RUN_DELAY_MS + 20_000);
  setInterval(summaryTick, REPORT_CHECK_MS);

  // The daily tracker alert (config/tracker-sheets.json alerts): once a day at the send time, only when something is new.
  const { maybeSendTrackerAlert } = await import("@/lib/tracker/alerts");
  const trackerTick = () => maybeSendTrackerAlert(new Date()).catch((e: Error) => console.error("[tracker] alert tick failed:", e.message));
  setTimeout(trackerTick, FIRST_RUN_DELAY_MS + 30_000);
  setInterval(trackerTick, REPORT_CHECK_MS);
}
