// POST /api/admin/cmo/ask  { messages: [{role, content}], range, from?, to?, dryRun? }
// One CMO answer (docs/DECISIONS.md #109): the chat so far (ending with the
// user's new message) plus the live numbers for the range go to the
// Anthropic Messages API with no tools; the reply comes back as Markdown
// with any questions for the admin parsed out. dryRun=true builds the
// prompt and reports its size without calling the model (tests). Admins
// only (404 for anyone else signed in); reads the local cache only; never
// GHL or Meta.

import { NextResponse } from "next/server";
import { isRangeKey, resolveRange, type RangeKey } from "@/lib/dates";
import { isDenied } from "@/lib/guard";
import { askCmo, prepareCmo, type ChatTurn } from "@/lib/cmo/ask";
import { requireCmoAdmin } from "@/lib/cmo/guard";
import { CMO_CONTEXT_CAP } from "@/lib/cmo/context";

export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<NextResponse> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  let body: { messages?: ChatTurn[]; range?: string; from?: string; to?: string; dryRun?: boolean };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "The request body must be JSON." }, { status: 400 });
  }
  const key: RangeKey = isRangeKey(body.range) ? body.range : "this_month";
  const now = new Date();
  const range = resolveRange(key, now, { from: body.from, to: body.to });
  const turns = Array.isArray(body.messages) ? body.messages : [];
  if (body.dryRun) {
    const p = prepareCmo(range, turns, now);
    return NextResponse.json({ ok: true, dryRun: true, range: range.label, cap: CMO_CONTEXT_CAP, context: { chars: p.context.chars, adLimit: p.context.adLimit, adsListed: p.context.adsListed, adsSummarised: p.context.adsSummarised, truncated: p.context.truncated }, systemChars: p.system.length, turns: p.messages.length });
  }
  if (turns.length === 0 || turns[turns.length - 1].role !== "user") return NextResponse.json({ ok: false, error: "Send the chat so far, ending with your message." }, { status: 400 });
  const a = await askCmo(range, turns, fetch, now);
  return NextResponse.json({ ...a, range: range.label }, { status: a.ok ? 200 : 502 });
}
