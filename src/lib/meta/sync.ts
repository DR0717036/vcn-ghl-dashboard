// Meta ads sync (owner request 2026-12-14; docs/DECISIONS.md #104). Runs
// every 15 minutes right after the GHL core sync (src/instrumentation.ts),
// outside the core sync's phases so a Meta problem never marks a GHL sync as
// partial. READ-ONLY: every call is a GET (src/lib/meta/http.ts has nothing
// else). Per ad account, each run:
//   1. re-reads the account, its campaigns, ad sets and ads (names, status,
//      budgets, the creative's thumbnail);
//   2. re-reads the last rereadDays days of daily insights at every level
//      (account / campaign / ad set / ad), because Meta revises recent days
//      as late attribution lands;
//   3. backfills history in windows of backfillWindowDays, newest first,
//      until backfillMonths back (or the account's backfillFrom day in
//      config/marketing.json), at most backfillWindowsPerRun windows per
//      run; progress is kept in sync_state so a restart resumes where it was.
// Rate limits: the X-Business-Use-Case-Usage header is read on every reply;
// at rateLimitPausePct the run stops and the next cycle resumes. A throttling
// error (code 4 / 17 / 613 / 80000…) pauses the sync for the time Meta
// reports. One sync_runs row per run (kind "meta") for the Mapping page.

import { finishSyncRun, getState, markInterruptedRuns, setState, startSyncRun } from "@/lib/db";
import { nyDayKey } from "@/lib/dates";
import { accountConfig, marketingConfig } from "@/lib/marketing/config";
import { getMetaEnv, maskAccountId, metaConfigured } from "@/lib/meta/env";
import { metaUsagePeak, type MetaErr, type MetaResult } from "@/lib/meta/http";
import { getAccount, insights, listAds, listAdsets, listCampaigns, type InsightLevel, type InsightRow, type Page, getLeadForm, leadFormOf } from "@/lib/meta/read";
import { leadFormsToCheck, toDaily, upsertAccount, upsertAds, upsertAdsets, upsertCampaigns, upsertInsights, upsertLeadForm, upsertNamesFromInsights } from "@/lib/meta/store";

export const META_SYNC_KIND = "meta";
const RUN_BUDGET_MS = 8 * 60 * 1000;
const LEVELS: InsightLevel[] = ["account", "campaign", "adset", "ad"];

export interface MetaPhase {
  phase: string;
  ok: boolean;
  count: number;
  error?: string;
}

export interface MetaSyncResult {
  runId: number | null;
  ok: boolean;
  /** Set when the run did not start (not configured, disabled, paused). */
  skipped?: string;
  phases: MetaPhase[];
  summary: string;
}

export interface BackfillState {
  /** The earliest day loaded so far (YYYY-MM-DD). */
  earliest: string;
  /** The day the backfill stops at (today minus backfillMonths, or the account's backfillFrom). */
  target: string;
  /** When the backfill reached its target (ISO). */
  doneAt?: string;
}

let running = false;
let deadlineAt = 0;
export function isMetaSyncRunning(): boolean {
  return running;
}
const pastDeadline = () => deadlineAt > 0 && Date.now() > deadlineAt;

export function addDayKey(key: string, n: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function addMonthsKey(key: string, n: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}

export function backfillStateFor(actId: string): BackfillState | null {
  const raw = getState(`meta:backfill:${actId}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as BackfillState;
  } catch {
    return null;
  }
}
/** When the sync is paused for Meta's rate limit (ISO), or null. */
export function metaPausedUntil(): string | null {
  const v = getState("meta:paused_until");
  return v && Date.parse(v) > Date.now() ? v : null;
}

function describe(r: MetaErr): string {
  return `${r.kind}: ${r.error}`;
}

/** Read every page of a list edge; a bad_request on the status filter retries without it (the default then leaves out archived items). */
async function listAll<T>(fetchPage: (after: string | undefined, withFilter: boolean) => Promise<MetaResult<Page<T>>>): Promise<{ ok: true; items: T[] } | { ok: false; err: MetaErr }> {
  const items: T[] = [];
  let withFilter = true;
  let after: string | undefined;
  for (let page = 0; page < 200; page++) {
    const r = await fetchPage(after, withFilter);
    if (!r.ok) {
      if (r.kind === "bad_request" && withFilter && page === 0) {
        withFilter = false;
        page--;
        continue;
      }
      return { ok: false, err: r };
    }
    items.push(...(r.data.data ?? []));
    after = r.data.paging?.next ? r.data.paging.cursors?.after : undefined;
    if (!after) break;
  }
  return { ok: true, items };
}

export async function runMetaSync(trigger: "scheduler" | "manual"): Promise<MetaSyncResult> {
  const cfg = marketingConfig();
  if (!metaConfigured()) return { runId: null, ok: false, skipped: "Meta is not configured: META_ACCESS_TOKEN and META_AD_ACCOUNT_IDS must be set.", phases: [], summary: "" };
  if (!cfg.enabled) return { runId: null, ok: false, skipped: "The Meta sync is disabled in config/marketing.json (enabled: false).", phases: [], summary: "" };
  const paused = metaPausedUntil();
  if (paused && trigger === "scheduler") return { runId: null, ok: false, skipped: `Paused for Meta's rate limit until ${paused}.`, phases: [], summary: "" };
  if (running) throw new Error("A Meta sync is already running.");
  running = true;
  deadlineAt = Date.now() + RUN_BUDGET_MS;
  const interrupted = markInterruptedRuns(META_SYNC_KIND);
  if (interrupted) console.warn(`[meta] ${interrupted} earlier run(s) never finished (server restarted); marked interrupted.`);
  const runId = startSyncRun(META_SYNC_KIND);
  const nowIso = new Date().toISOString();
  const today = nyDayKey(new Date());
  const env = getMetaEnv();
  const phases: MetaPhase[] = [];
  let stop: string | null = null;
  const notes: string[] = [];
  const leadType = cfg.leadActionType;

  const pauseFor = (minutes: number, why: string) => {
    const until = new Date(Date.now() + Math.max(1, minutes) * 60_000).toISOString();
    setState("meta:paused_until", until);
    stop = `${why}; paused until ${until}`;
  };
  const usageCheck = () => {
    const peak = metaUsagePeak();
    if (peak >= cfg.sync.rateLimitPausePct && !stop) pauseFor(5, `Meta usage reached ${peak}% of the limit`);
  };
  const onErr = (r: MetaErr) => {
    if (r.kind === "rate_limited") pauseFor(r.waitMinutes ?? 5, `Meta throttled the sync (${r.error})`);
  };

  /** Daily insights for every level over [since, until]; stores what it reads. Returns the rows stored, or the error. */
  const fetchWindow = async (act: string, since: string, until: string): Promise<{ ok: true; rows: number } | { ok: false; err: MetaErr }> => {
    let rows = 0;
    for (const level of LEVELS) {
      let after: string | undefined;
      for (let page = 0; page < 500; page++) {
        if (stop || pastDeadline()) return { ok: false, err: { ok: false, status: null, kind: "other", error: stop ?? "past the 8-minute run budget" } };
        const r = await insights(act, level, since, until, after);
        if (!r.ok) {
          onErr(r);
          return { ok: false, err: r };
        }
        const list: InsightRow[] = r.data.data ?? [];
        const daily = list.map((x) => toDaily(level, act, x, leadType)).filter((x): x is NonNullable<typeof x> => x !== null);
        rows += upsertInsights(daily, nowIso);
        if (level !== "account") upsertNamesFromInsights(act, list, nowIso);
        usageCheck();
        after = r.data.paging?.next ? r.data.paging.cursors?.after : undefined;
        if (!after) break;
      }
    }
    return { ok: true, rows };
  };

  try {
    for (const act of env.accountIds) {
      if (stop || pastDeadline()) break;
      const label = maskAccountId(act);
      // 1. the account and its objects
      const acc = await getAccount(act);
      if (!acc.ok) {
        phases.push({ phase: `${label} account`, ok: false, count: 0, error: describe(acc) });
        onErr(acc);
        continue;
      }
      upsertAccount(acc.data, act, nowIso);
      usageCheck();
      const entities: { name: string; count: number }[] = [];
      let entityErr: string | null = null;
      const c = await listAll((after, f) => listCampaigns(act, after, f));
      if (c.ok) {
        upsertCampaigns(act, c.items, nowIso);
        entities.push({ name: "campaigns", count: c.items.length });
      } else {
        entityErr = `campaigns ${describe(c.err)}`;
        onErr(c.err);
      }
      if (!entityErr && !stop) {
        const s = await listAll((after, f) => listAdsets(act, after, f));
        if (s.ok) {
          upsertAdsets(act, s.items, nowIso);
          entities.push({ name: "ad sets", count: s.items.length });
        } else {
          entityErr = `ad sets ${describe(s.err)}`;
          onErr(s.err);
        }
      }
      if (!entityErr && !stop) {
        const a = await listAll((after, f) => listAds(act, after, f));
        if (a.ok) {
          upsertAds(act, a.items, nowIso);
          entities.push({ name: "ads", count: a.items.length });
          // Decision #116: the lead form behind each ad, read once per form a week (GET /{form_id}); unreadable with the ads token alone, and then the reason is kept.
          const toCheck = leadFormsToCheck(a.items.map((ad) => leadFormOf(ad.creative).formId ?? ""), nowIso).slice(0, 25);
          let formsRead = 0;
          for (const formId of toCheck) {
            const f = await getLeadForm(formId);
            if (f.ok) {
              upsertLeadForm(formId, { name: f.data.name ?? null, status: f.data.status ?? null, locale: f.data.locale ?? null }, null, nowIso);
              formsRead += 1;
            } else {
              upsertLeadForm(formId, null, describe(f), nowIso);
            }
          }
          if (toCheck.length) entities.push({ name: `lead forms checked (${formsRead} readable)`, count: toCheck.length });
        } else {
          entityErr = `ads ${describe(a.err)}`;
          onErr(a.err);
        }
      }
      usageCheck();
      phases.push({ phase: `${label} objects`, ok: entityErr === null, count: entities.reduce((s, e) => s + e.count, 0), error: entityErr ?? undefined });
      if (stop) break;

      // 2. the recent days, re-read every run
      const lastDay = getState(`meta:last_day:${act}`);
      const since = addDayKey(lastDay && lastDay < today ? lastDay : today, -cfg.sync.rereadDays);
      const inc = await fetchWindow(act, since, today);
      if (inc.ok) {
        setState(`meta:last_day:${act}`, today);
        phases.push({ phase: `${label} recent days`, ok: true, count: inc.rows });
        notes.push(`${label}: ${inc.rows.toLocaleString("en-US")} rows re-read (${since} to ${today})`);
      } else {
        phases.push({ phase: `${label} recent days`, ok: false, count: 0, error: describe(inc.err) });
        if (stop) break;
        continue;
      }

      // 3. history, newest window first, resumable
      const target = accountConfig(act, cfg)?.backfillFrom ?? addMonthsKey(today, -cfg.sync.backfillMonths);
      const bf: BackfillState = backfillStateFor(act) ?? { earliest: since, target };
      if (bf.target !== target) {
        // config/marketing.json changed the start day since the last run: keep what is loaded, move the target.
        bf.target = target;
        if (bf.earliest > target) delete bf.doneAt;
        else if (!bf.doneAt) bf.doneAt = new Date().toISOString();
        setState(`meta:backfill:${act}`, JSON.stringify(bf));
      }
      let windows = 0;
      let backRows = 0;
      let backErr: string | null = null;
      while (bf.earliest > bf.target && windows < cfg.sync.backfillWindowsPerRun && !stop && !pastDeadline()) {
        const until = addDayKey(bf.earliest, -1);
        const sinceW = [bf.target, addDayKey(until, -(cfg.sync.backfillWindowDays - 1))].sort()[1];
        const w = await fetchWindow(act, sinceW, until);
        if (!w.ok) {
          backErr = describe(w.err);
          break;
        }
        bf.earliest = sinceW;
        windows += 1;
        backRows += w.rows;
        if (bf.earliest <= bf.target) bf.doneAt = new Date().toISOString();
        setState(`meta:backfill:${act}`, JSON.stringify(bf));
      }
      if (windows === 0 && !backfillStateFor(act)) setState(`meta:backfill:${act}`, JSON.stringify(bf));
      const left = bf.earliest > bf.target ? Math.ceil((Date.parse(bf.earliest) - Date.parse(bf.target)) / 86_400_000 / cfg.sync.backfillWindowDays) : 0;
      phases.push({ phase: `${label} history`, ok: backErr === null, count: backRows, error: backErr ?? undefined });
      notes.push(`${label}: history from ${bf.earliest}${left > 0 ? ` (${left} window${left === 1 ? "" : "s"} to go)` : " (complete)"}${windows > 0 ? `, ${backRows.toLocaleString("en-US")} rows loaded in ${windows} window${windows === 1 ? "" : "s"}` : ""}`);
    }
  } finally {
    const okCount = phases.filter((p) => p.ok).length;
    const ok = phases.length > 0 && okCount === phases.length;
    const peak = metaUsagePeak();
    const summary = `${ok ? `All ${phases.length} steps succeeded` : `${okCount} of ${phases.length} steps succeeded`}. ${notes.join(" · ")}${notes.length ? ". " : ""}Meta usage ${peak}%${stop ? `. Stopped early: ${stop}` : ""}${phases.some((p) => !p.ok) ? `. ${phases.filter((p) => !p.ok).map((p) => `${p.phase}: ${p.error}`).join("; ")}` : ""}`;
    finishSyncRun(runId, ok, phases.length, okCount, summary);
    if (ok) setState("meta:last_ok_at", nowIso);
    setState("meta:last_summary", summary);
    deadlineAt = 0;
    running = false;
  }
  return { runId, ok: phases.length > 0 && phases.every((p) => p.ok), phases, summary: getState("meta:last_summary") ?? "" };
}
