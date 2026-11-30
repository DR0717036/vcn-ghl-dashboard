// GET  /api/admin/tracker            — the latest tracker cross-check report (stored by the last run)
// GET  /api/admin/tracker?run=1      — run the check now (reads the published Google Sheet), then return it
// GET  /api/admin/tracker?preview=1  — the alert email as HTML, built from every open mismatch (nothing sent)
// POST /api/admin/tracker  { "action": "test-email" } — send the alert, with every open mismatch, to the
//      signed-in admin only, marked [TEST]; nothing is marked as alerted, so the scheduled email is unchanged.
// Admin only. Reads the cache and docs.google.com; writes nothing to the sheet or to GHL.

import { NextResponse } from "next/server";
import { isDenied, requireAdminApi } from "@/lib/guard";
import { buildAlert, sendTrackerAlert } from "@/lib/tracker/alerts";
import { isTrackerRunning, latestTrackerCheck, openMismatches, runTrackerCheck } from "@/lib/tracker/run";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<NextResponse | Response> {
  const user = await requireAdminApi();
  if (isDenied(user)) return user;
  const sp = new URL(req.url).searchParams;
  const now = new Date();
  if (sp.get("preview") === "1") {
    const items = openMismatches(false);
    const latest = latestTrackerCheck();
    const c = buildAlert(items, now, { test: true, unmappedTabs: latest?.report?.unmappedTabs.map((t) => t.name) ?? [] });
    return new Response(c.html, { headers: { "content-type": "text/html; charset=utf-8" } });
  }
  if (sp.get("run") === "1") {
    if (isTrackerRunning()) return NextResponse.json({ ok: false, error: "A tracker check is already running; try again in a minute." }, { status: 409 });
    const report = await runTrackerCheck(user.email ?? "admin", now);
    return NextResponse.json({ ok: !report.error, report });
  }
  const latest = latestTrackerCheck();
  if (!latest) return NextResponse.json({ ok: false, error: "No tracker check has run yet. Add ?run=1 to run one now." }, { status: 404 });
  return NextResponse.json({ ok: latest.row.ok === 1, checkedAt: latest.row.started_at, summary: latest.row.summary, report: latest.report });
}

export async function POST(req: Request): Promise<NextResponse> {
  const user = await requireAdminApi();
  if (isDenied(user)) return user;
  let body: { action?: unknown } = {};
  try {
    body = (await req.json()) as { action?: unknown };
  } catch {
    body = {};
  }
  if (body.action !== "test-email") return NextResponse.json({ ok: false, error: 'action must be "test-email"' }, { status: 400 });
  if (!user.email) return NextResponse.json({ ok: false, error: "No email on the signed-in account." }, { status: 400 });
  const r = await sendTrackerAlert({ kind: "test", to: [user.email.toLowerCase()], now: new Date(), triggeredBy: user.email });
  return NextResponse.json(r);
}
