// GET /api/admin/marketing/ngt-pdf?month=YYYY-MM[&theme=light|dark][&inline=1]
// (theme: light = white, for printing, the default here; dark = the dashboard's screen theme)
// The NGT (funder) section for one month as a PDF (owner request
// 2026-12-16; docs/DECISIONS.md #108): Veteran figures and the not-earning
// total only, no Army detail. Server-drawn; admins only; reads the local
// cache only; never GHL or Meta.

import { NextResponse } from "next/server";
import { fmtDateTime } from "@/lib/dates";
import { getState } from "@/lib/db";
import { isDenied, requireAdminApi } from "@/lib/guard";
import { businessConfig } from "@/lib/marketing/business";
import { LEAD_TYPE_RULE_TEXT } from "@/lib/marketing/leadType";
import { funderInfo, ngtMonth } from "@/lib/marketing/outcomes";
import { renderNgtMonthPdf } from "@/lib/marketing/pdf";
import { pdfTheme } from "@/lib/pdf/doc";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<NextResponse> {
  const user = await requireAdminApi();
  if (isDenied(user)) return user;
  const sp = new URL(req.url).searchParams;
  const monthKey = sp.get("month") ?? "";
  const inline = sp.get("inline") === "1";
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return NextResponse.json({ ok: false, error: "month must be written YYYY-MM." }, { status: 400 });
  const now = new Date();
  const month = ngtMonth(monthKey, now);
  if (!month) return NextResponse.json({ ok: false, error: `${monthKey} is outside the funder's span (from ${businessConfig().funder.since} to today).` }, { status: 404 });
  const ngt = funderInfo();
  const metaAsOf = getState("meta:last_ok_at");
  const pdf = renderNgtMonthPdf({ month, ngt, generatedAt: fmtDateTime(now), metaAsOf: metaAsOf ? fmtDateTime(metaAsOf) : null, typeRule: LEAD_TYPE_RULE_TEXT, theme: pdfTheme(sp.get("theme"), "light") });
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="ngt-${monthKey}.pdf"`, "Cache-Control": "private, no-store" } });
}
