// The daily tracker alert (owner request 2026-11-30): once a day at the
// configured New York time, one email with every mismatch found since the
// last email, grouped by rep, with the likely reason. Skipped, and the skip
// logged, when there is nothing new. Sent from the Gmail account in
// GMAIL_USER (config/tracker-sheets.json alerts.from must be that account or
// one of its aliases). Logged in tracker_alert_sends for the Mapping page.

import { getDb } from "@/lib/db";
import { fmtDay, nyDate, nyDayKey, nyParts } from "@/lib/dates";
import { gmailConfigured, sendGmail, type MailMessage } from "@/lib/mailer";
import { REASON_LABELS, type MismatchRow } from "./types";
import { trackerConfig, type TrackerAlertsConfig } from "./config";
import { latestTrackerCheck, markAlerted, openMismatches, type StoredMismatch } from "./run";

export interface TrackerAlertSendRow {
  id: number;
  day: string;
  kind: string;
  recipients: string;
  started_at: string;
  finished_at: string | null;
  ok: number | null;
  count: number;
  message_id: string | null;
  error: string | null;
  triggered_by: string | null;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmtKey = (d: string | null) => (d ? new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }) : "—");

export interface AlertContent {
  subject: string;
  text: string;
  html: string;
  count: number;
}

/** The email for a set of mismatches (shared by the scheduled send, the test send and the admin preview). */
export function buildAlert(items: StoredMismatch[], now: Date, opts: { test?: boolean; dashboardUrl?: string; unmappedTabs?: string[] } = {}): AlertContent {
  const cfg = trackerConfig().alerts;
  const dateText = fmtDay(now);
  const subject = `${opts.test ? "[TEST] " : ""}${cfg.subject.replace("{date}", dateText)} · ${items.length} ${items.length === 1 ? "mismatch" : "mismatches"}`;
  const byRep = new Map<string, MismatchRow[]>();
  for (const it of items) {
    const a = byRep.get(it.detail.repName) ?? [];
    a.push(it.detail);
    byRep.set(it.detail.repName, a);
  }
  const sideLabel = (s: MismatchRow["side"]) => (s === "sheet_only" ? "Logged on the sheet, not counted by the dashboard" : "Counted by the dashboard, not logged on the sheet");
  const url = (opts.dashboardUrl ?? process.env.AUTH_URL ?? "").replace(/\/+$/, "");

  const textParts: string[] = [`Tracker vs dashboard · ${dateText}`, "", `${items.length} new ${items.length === 1 ? "mismatch" : "mismatches"} between the Google Sheets tracker and the dashboard's submission ledger (current and previous month). The sheet is reference only; no dashboard number changed.`, ""];
  const htmlParts: string[] = [];
  for (const [rep, rows] of byRep) {
    textParts.push(`${rep} (${rows.length})`);
    htmlParts.push(`<h3 style="margin:20px 0 6px;font:600 15px/1.3 Arial,sans-serif;color:#0f1f3d">${esc(rep)} <span style="color:#6b7280;font-weight:400">· ${rows.length}</span></h3>`);
    for (const side of ["sheet_only", "dashboard_only"] as const) {
      const part = rows.filter((r) => r.side === side);
      if (part.length === 0) continue;
      textParts.push(`  ${sideLabel(side)}:`);
      htmlParts.push(`<div style="font:600 12px/1.4 Arial,sans-serif;color:#374151;margin:8px 0 4px">${esc(sideLabel(side))}</div>`);
      htmlParts.push(`<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;font:13px/1.4 Arial,sans-serif;color:#111827"><tr style="background:#f3f4f6"><th align="left" style="padding:6px 8px;border-bottom:1px solid #e5e7eb">Name</th><th align="left" style="padding:6px 8px;border-bottom:1px solid #e5e7eb">Date</th><th align="left" style="padding:6px 8px;border-bottom:1px solid #e5e7eb">Program</th><th align="left" style="padding:6px 8px;border-bottom:1px solid #e5e7eb">Likely reason</th></tr>`);
      for (const r of part) {
        textParts.push(`    - ${r.name} · ${fmtKey(r.day)} · ${r.program} · ${REASON_LABELS[r.reasonKind]}: ${r.reason}${r.ghlUrl ? ` · ${r.ghlUrl}` : ""}`);
        const name = r.ghlUrl ? `<a href="${esc(r.ghlUrl)}" style="color:#1d4ed8">${esc(r.name)}</a>` : esc(r.name);
        htmlParts.push(`<tr><td style="padding:6px 8px;border-bottom:1px solid #f1f5f9;vertical-align:top;white-space:nowrap">${name}</td><td style="padding:6px 8px;border-bottom:1px solid #f1f5f9;vertical-align:top;white-space:nowrap">${esc(fmtKey(r.day))}</td><td style="padding:6px 8px;border-bottom:1px solid #f1f5f9;vertical-align:top">${esc(r.program)}</td><td style="padding:6px 8px;border-bottom:1px solid #f1f5f9;vertical-align:top"><b>${esc(REASON_LABELS[r.reasonKind])}.</b> ${esc(r.reason)}<div style="color:#6b7280;font-size:12px">${esc(r.detail)}</div></td></tr>`);
      }
      htmlParts.push(`</table>`);
    }
    textParts.push("");
  }
  if (opts.unmappedTabs && opts.unmappedTabs.length > 0) {
    textParts.push(`Tabs on the sheet that are not mapped to a rep and not on the ignore list (decide in config/tracker-sheets.json): ${opts.unmappedTabs.join(", ")}`, "");
    htmlParts.push(`<p style="font:13px/1.5 Arial,sans-serif;color:#92400e;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;padding:8px 10px;margin:16px 0"><b>Tabs that need a decision:</b> ${esc(opts.unmappedTabs.join(", "))} — not mapped to a rep and not on the ignore list in config/tracker-sheets.json, so they were not compared.</p>`);
  }
  textParts.push(url ? `Details: ${url}/#rep-performance (Tracker vs dashboard card) · ${url}/mapping` : "", "Nothing was written to the sheet or to GHL.");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc"><div style="max-width:860px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:24px">
<h2 style="margin:0 0 4px;font:700 20px/1.2 Arial,sans-serif;color:#0f1f3d">Tracker vs dashboard · ${esc(dateText)}</h2>
<p style="margin:0 0 12px;font:13px/1.5 Arial,sans-serif;color:#374151">${items.length} new ${items.length === 1 ? "mismatch" : "mismatches"} between the Google Sheets enrollment tracker and the dashboard's submission ledger, for the current and the previous month. A match needs the same phone or email (or the same name) and dates at most ${trackerConfig().dateToleranceDays} days apart. The sheet is reference only: no dashboard number changed, and nothing was written to the sheet or to GHL.</p>
${htmlParts.join("\n")}
<p style="margin:20px 0 0;font:12px/1.5 Arial,sans-serif;color:#6b7280">${url ? `<a href="${esc(url)}/#rep-performance" style="color:#1d4ed8">Tracker vs dashboard card</a> · <a href="${esc(url)}/mapping" style="color:#1d4ed8">Mapping page log</a> · ` : ""}Sent once a day at ${trackerConfig().alerts.sendTime.hour}:${String(trackerConfig().alerts.sendTime.minute).padStart(2, "0")} New York when there is something new.</p>
</div></body></html>`;
  return { subject, text: textParts.join("\n"), html, count: items.length };
}

export interface AlertOutcome {
  ok: boolean;
  skipped?: string;
  count: number;
  recipients: string[];
  messageId: string | null;
  error: string | null;
}

/**
 * Send one alert. Scheduled: every open mismatch not carried by an earlier
 * email; nothing new → logged as skipped, nothing sent. Test: every open
 * mismatch, to the given addresses only, without marking anything as alerted.
 */
export async function sendTrackerAlert(opts: { kind: "scheduled" | "test"; to: string[]; now: Date; triggeredBy: string }): Promise<AlertOutcome> {
  const db = getDb();
  const cfg = trackerConfig();
  const day = nyDayKey(opts.now);
  const startedAt = opts.now.toISOString();
  const items = openMismatches(opts.kind === "scheduled");
  const latest = latestTrackerCheck();
  const unmapped = latest?.report?.unmappedTabs.map((t) => t.name) ?? [];
  let id: number;
  try {
    id = Number(db.prepare(`INSERT INTO tracker_alert_sends (day, kind, recipients, started_at, triggered_by) VALUES (?, ?, ?, ?, ?)`).run(day, opts.kind, opts.to.join(", "), startedAt, opts.triggeredBy).lastInsertRowid);
  } catch (e) {
    if (/UNIQUE/i.test((e as Error).message)) return { ok: true, skipped: "already sent or skipped today", count: 0, recipients: opts.to, messageId: null, error: null };
    throw e;
  }
  const finish = (ok: boolean, count: number, messageId: string | null, error: string | null) => db.prepare(`UPDATE tracker_alert_sends SET finished_at = ?, ok = ?, count = ?, message_id = ?, error = ? WHERE id = ?`).run(new Date().toISOString(), ok ? 1 : 0, count, messageId, error, id);
  if (items.length === 0 && unmapped.length === 0) {
    finish(true, 0, null, opts.kind === "scheduled" ? "Nothing new: every logged submission matches the dashboard (or was reported already)." : "Nothing to report: no open mismatch.");
    return { ok: true, skipped: "nothing new", count: 0, recipients: opts.to, messageId: null, error: null };
  }
  const g = gmailConfigured();
  if (!g.ok) {
    finish(false, items.length, null, `Gmail is not configured: ${g.reason}`);
    return { ok: false, count: items.length, recipients: opts.to, messageId: null, error: g.reason ?? "Gmail not configured" };
  }
  const content = buildAlert(items, opts.now, { test: opts.kind === "test", unmappedTabs: unmapped });
  const msg: MailMessage = { from: cfg.alerts.from, to: opts.to, subject: content.subject, text: content.text, html: content.html };
  let messageId: string | null = null;
  let error: string | null = null;
  for (let attempt = 1; attempt <= 2 && !messageId; attempt++) {
    try {
      messageId = (await sendGmail(msg)).messageId;
    } catch (e) {
      error = (e as Error).message;
    }
  }
  if (messageId && opts.kind === "scheduled") markAlerted(items.map((i) => i.key), new Date().toISOString());
  finish(messageId !== null, items.length, messageId, messageId ? null : error);
  return { ok: messageId !== null, count: items.length, recipients: opts.to, messageId, error: messageId ? null : error };
}

let busy = false;
let devNoticeShown = false;

/** The send instant for a day, New York. */
function sendInstant(y: number, m: number, d: number, a: TrackerAlertsConfig): Date {
  return nyDate(y, m, d, a.sendTime.hour, a.sendTime.minute);
}

/** The next scheduled send, for the Mapping page. */
export function nextAlertAt(now: Date): Date {
  const a = trackerConfig().alerts;
  const p = nyParts(now);
  const today = sendInstant(p.y, p.m, p.d, a);
  return today.getTime() > now.getTime() ? today : sendInstant(p.y, p.m, p.d + 1, a);
}

/** Scheduler tick (every minute). Sends today's alert once the send time has passed, within catchUpHours, once per day. */
export async function maybeSendTrackerAlert(now: Date): Promise<void> {
  if (busy) return;
  if (process.env.NODE_ENV !== "production" && process.env.TRACKER_SCHEDULER !== "1") {
    if (!devNoticeShown) {
      devNoticeShown = true;
      console.log("[tracker] scheduled alerts are off outside production (set TRACKER_SCHEDULER=1 to enable here); the check itself still runs.");
    }
    return;
  }
  const cfg = trackerConfig();
  if (!cfg.enabled || !cfg.alerts.enabled) return;
  const p = nyParts(now);
  const at = sendInstant(p.y, p.m, p.d, cfg.alerts);
  if (now.getTime() < at.getTime() || now.getTime() > at.getTime() + cfg.alerts.catchUpHours * 3_600_000) return;
  const day = nyDayKey(now);
  const done = getDb().prepare(`SELECT 1 FROM tracker_alert_sends WHERE day = ? AND kind = 'scheduled'`).get(day);
  if (done) return;
  if (cfg.alerts.recipients.length === 0) {
    console.warn("[tracker] alerts are enabled but config/tracker-sheets.json has no recipients; nothing sent.");
    return;
  }
  const latest = latestTrackerCheck();
  if (!latest || nyDayKey(new Date(latest.row.started_at)) !== day) {
    console.warn("[tracker] no check has run today yet; the alert waits for one.");
    return;
  }
  busy = true;
  try {
    const r = await sendTrackerAlert({ kind: "scheduled", to: cfg.alerts.recipients, now, triggeredBy: "scheduler" });
    console.log(`[tracker] daily alert ${r.skipped ? `skipped (${r.skipped})` : r.ok ? `sent (${r.count} mismatches)` : `NOT sent: ${r.error}`}`);
  } catch (e) {
    console.error("[tracker] alert tick failed:", (e as Error).message);
  } finally {
    busy = false;
  }
}

export function latestTrackerAlertSends(limit = 10): TrackerAlertSendRow[] {
  return getDb().prepare(`SELECT id, day, kind, recipients, started_at, finished_at, ok, count, message_id, error, triggered_by FROM tracker_alert_sends ORDER BY id DESC LIMIT ?`).all(limit) as unknown as TrackerAlertSendRow[];
}
