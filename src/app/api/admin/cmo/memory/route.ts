// GET  /api/admin/cmo/memory            → the saved Business Q&A entries
// POST /api/admin/cmo/memory {question, answer, chatId?} → appends one entry to
// config/cmo-context.md (the only write the dashboard makes to that file;
// it never rewrites what is there). Admins only (404 for anyone else
// signed in). docs/DECISIONS.md #109.

import { NextResponse } from "next/server";
import { isDenied } from "@/lib/guard";
import { requireCmoAdmin } from "@/lib/cmo/guard";
import { appendQa, savedQa } from "@/lib/cmo/memory";
import { recordAction } from "@/lib/cmo/chats";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  return NextResponse.json({ ok: true, entries: savedQa() });
}

export async function POST(req: Request): Promise<NextResponse> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  let body: { question?: string; answer?: string; chatId?: string };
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
    // Note the action on the chat it came from (decision #114), so the reopened chat shows the question as answered.
    if (typeof body.chatId === "string" && body.chatId) {
      try {
        recordAction(user.email, body.chatId, { at: new Date().toISOString(), kind: "save_qa", question, answer });
      } catch (e) {
        console.warn(`[cmo] chat action not recorded: ${(e as Error).message}`);
      }
    }
    return NextResponse.json({ ok: true, appendedChars: appended.length, entries: savedQa() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
