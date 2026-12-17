// GET /api/admin/marketing/pdf?range=<key>[&from=YYYY-MM-DD&to=YYYY-MM-DD][&theme=dark|light][&inline=1]
// (theme: dark = the dashboard's screen theme, the default here; light = white, for printing)
// (inline=1 opens the PDF in the browser tab instead of downloading it)
// The Marketing report as a PDF for one date range (owner request
// 2026-12-16; docs/DECISIONS.md #108): the account cards, the active ads,
// the enrollments by ad and the NGT section. Drawn on the server
// (src/lib/marketing/pdf.ts) with no browser involved, so it works on the
// host. Admins only; reads the local cache only; never GHL or Meta.

import { NextResponse } from "next/server";
import { fmtDateTime, fmtRangeShort, isRangeKey, resolveRange, type RangeKey } from "@/lib/dates";
import { getState } from "@/lib/db";
import { isDenied, requireAdminApi } from "@/lib/guard";
import { businessConfig } from "@/lib/marketing/business";
import { marketingConfig } from "@/lib/marketing/config";
import { LEAD_TYPE_RULE_TEXT } from "@/lib/marketing/leadType";
import { adTable, hierarchy, ngtData, splitCards, thresholdText } from "@/lib/marketing/outcomes";
import { renderMarketingPdf } from "@/lib/marketing/pdf";
import { pdfTheme } from "@/lib/pdf/doc";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<NextResponse> {
  const user = await requireAdminApi();
  if (isDenied(user)) return user;
  const sp = new URL(req.url).searchParams;
  const inline = sp.get("inline") === "1";
  const rangeParam = sp.get("range") ?? undefined;
  const key: RangeKey = isRangeKey(rangeParam) ? rangeParam : "this_month";
  const now = new Date();
  const range = resolveRange(key, now, { from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined });
  const metaAsOf = getState("meta:last_ok_at");
  const cfg = marketingConfig();
  const biz = businessConfig();
  const h = hierarchy();
  const table = adTable(range, now, cfg, biz, h);
  const pdf = renderMarketingPdf({
    rangeLabel: range.label,
    rangeText: fmtRangeShort(range.start, range.end, true),
    prevText: fmtRangeShort(range.prevStart, range.prevEnd, true),
    generatedAt: fmtDateTime(now),
    metaAsOf: metaAsOf ? fmtDateTime(metaAsOf) : null,
    cards: splitCards(range, cfg, biz, h),
    active: table.active,
    enrollments: table.enrollments,
    wonElsewhere: table.wonElsewhere,
    thresholds: [{ account: "every ad account", cps: thresholdText(table.thresholds.cps), cpwVeteran: thresholdText(table.thresholds.cpwVeteran), cpwArmy: thresholdText(table.thresholds.cpwArmy) }],
    attributionNote: table.attributionNote,
    typeRule: LEAD_TYPE_RULE_TEXT,
    ngt: ngtData(now, cfg, biz, h),
    theme: pdfTheme(sp.get("theme"), "dark"),
  });
  const name = `marketing-${key}${key === "custom" ? `-${sp.get("from") ?? ""}-${sp.get("to") ?? ""}` : ""}.pdf`.replace(/[^a-z0-9._-]/gi, "");
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
