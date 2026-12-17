// GET  /api/admin/cmo/memory            → the saved Business Q&A entries
// POST /api/admin/cmo/memory {question, answer} → appends one entry to
// config/cmo-context.md (the only write the dashboard makes to that file;
// it never rewrites what is there). Admins only (404 for anyone else
// signed in). docs/DECISIONS.md #109.

import { NextResponse } from "next/server";
import { isDenied } from "@/lib/guard";
import { requireCmoAdmin } from "@/lib/cmo/guard";
import { appendQa, savedQa } from "@/lib/cmo/memory";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  return NextResponse.json({ ok: true, entries: savedQa() });
}

export async function POST(req: Request): Promise<NextResponse> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  let body: { question?: string; answer?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "The request body must be JSON." }, { status: 400 });
  }
  const question = typeof body.question === "string" ? body.question.trim() : "";
  const answer = typeof body.answer === "string" ? body.answer.trim() : "";
  if (!question || !answer) return NextResponse.json({ ok: false, error: "Both the question and your answer are needed." }, { status: 400 });
  try {
    const appended = appendQa(question, answer);
    return NextResponse.json({ ok: true, appendedChars: appended.length, entries: savedQa() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
