// POST /api/admin/cmo/pdf  (form fields or JSON: title, question, answer,
// range, from?, to?, model?, theme=dark|light, inline=1)
// One CMO answer as a PDF (docs/DECISIONS.md #109), drawn on the server by
// src/lib/cmo/pdf.ts in the dark or the white print theme (white is the
// default for this one; it is a document to print or forward). Admins only
// (404 for anyone else signed in). The answer text comes from the page
// (what the admin sees); nothing is re-asked.

import { NextResponse } from "next/server";
import { fmtDateTime, fmtRangeShort, isRangeKey, resolveRange, type RangeKey } from "@/lib/dates";
import { getState } from "@/lib/db";
import { isDenied } from "@/lib/guard";
import { requireCmoAdmin } from "@/lib/cmo/guard";
import { renderCmoPdf } from "@/lib/cmo/pdf";
import { pdfTheme } from "@/lib/pdf/doc";

export const dynamic = "force-dynamic";

const MAX_ANSWER = 60_000;

export async function POST(req: Request): Promise<NextResponse> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  const ct = req.headers.get("content-type") ?? "";
  let f: Record<string, string> = {};
  try {
    if (ct.includes("application/json")) {
      const j = (await req.json()) as Record<string, unknown>;
      for (const [k, v] of Object.entries(j)) if (typeof v === "string") f[k] = v;
    } else {
      const fd = await req.formData();
      for (const [k, v] of fd.entries()) if (typeof v === "string") f[k] = v;
    }
  } catch {
    return NextResponse.json({ ok: false, error: "Send the answer as form fields or JSON." }, { status: 400 });
  }
  const answer = (f.answer ?? "").trim().slice(0, MAX_ANSWER);
  if (!answer) return NextResponse.json({ ok: false, error: "No answer text to export." }, { status: 400 });
  const key: RangeKey = isRangeKey(f.range) ? f.range : "this_month";
  const now = new Date();
  const range = resolveRange(key, now, { from: f.from || undefined, to: f.to || undefined });
  const metaAsOf = getState("meta:last_ok_at");
  const title = (f.title ?? "").trim() || "CMO answer";
  const pdf = renderCmoPdf({
    title,
    question: (f.question ?? "").trim() || "(free-form question)",
    answer,
    rangeText: `${range.label} · ${fmtRangeShort(range.start, range.end, true)}`,
    model: (f.model ?? "").trim() || "model not recorded",
    generatedAt: fmtDateTime(now),
    metaAsOf: metaAsOf ? fmtDateTime(metaAsOf) : null,
    theme: pdfTheme(f.theme, "light"),
  });
  const name = `cmo-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "answer"}-${key}.pdf`;
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${f.inline === "1" ? "inline" : "attachment"}; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
