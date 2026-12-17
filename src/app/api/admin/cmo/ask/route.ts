// POST /api/admin/cmo/ask  { messages: [{role, content}], range, from?, to?, dryRun?, chatId?, title? }
// The question and the answer are saved to the admin's chat (chatId; a new chat is created when
// none is given, titled from the question) and the response carries chatId and chatTitle
// (docs/DECISIONS.md #114).
// One CMO answer (docs/DECISIONS.md #109): the chat so far (ending with the
// user's new message) plus the live numbers for the range go to the
// Anthropic Messages API with no tools; the reply comes back as Markdown
// with any questions for the admin parsed out. dryRun=true builds the
// prompt and reports its size without calling the model (tests). Admins
// only (404 for anyone else signed in); reads the local cache only; never
// GHL or Meta.

import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { isRangeKey, resolveRange, type RangeKey } from "@/lib/dates";
import { isDenied } from "@/lib/guard";
import { askCmo, prepareCmo, type ChatTurn } from "@/lib/cmo/ask";
import { requireCmoAdmin } from "@/lib/cmo/guard";
import { CMO_CONTEXT_CAP } from "@/lib/cmo/context";
import { appendTurns, createChat, getChat, type StoredTurn } from "@/lib/cmo/chats";

export const dynamic = "force-dynamic";

/** Hashes of the two cached blocks (the system prompt and the live-numbers turn) and the cache_control flags, so a test can prove two builds in the same sync cycle are byte-identical (decision #114). */
function cacheFingerprint(p: ReturnType<typeof prepareCmo>): { system: string; liveNumbers: string; liveChars: number; systemCached: boolean; liveCached: boolean; laterTurnsCached: number } {
  const sha = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 16);
  const first = p.messages[0];
  const liveBlock = Array.isArray(first.content) ? first.content[0] : null;
  const later = p.messages.slice(1).filter((m) => Array.isArray(m.content) && m.content.some((b) => b.cache_control)).length;
  return { system: sha(p.system), liveNumbers: sha(liveBlock?.text ?? ""), liveChars: liveBlock?.text.length ?? 0, systemCached: true, liveCached: Boolean(liveBlock?.cache_control), laterTurnsCached: later };
}

export async function POST(req: Request): Promise<NextResponse> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  let body: { messages?: ChatTurn[]; range?: string; from?: string; to?: string; dryRun?: boolean; chatId?: string; title?: string };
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
    return NextResponse.json({ ok: true, dryRun: true, range: range.label, cap: CMO_CONTEXT_CAP, context: { chars: p.context.chars, adLimit: p.context.adLimit, adsListed: p.context.adsListed, adsSummarised: p.context.adsSummarised, truncated: p.context.truncated }, systemChars: p.system.length, turns: p.messages.length, cache: cacheFingerprint(p) });
  }
  if (turns.length === 0 || turns[turns.length - 1].role !== "user") return NextResponse.json({ ok: false, error: "Send the chat so far, ending with your message." }, { status: 400 });
  const a = await askCmo(range, turns, fetch, now);
  // Save the exchange to the admin's chat (their own chats only; a chatId that is not theirs starts a new chat rather than touching anyone else's).
  let chatId: string | null = null;
  let chatTitle: string | null = null;
  try {
    const asked = turns[turns.length - 1];
    const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 200) : "Question";
    const userTurn: StoredTurn = { role: "user", content: asked.content, at: now.toISOString(), title };
    const answerTurn: StoredTurn = { role: "assistant", content: a.reply, at: new Date().toISOString(), title, model: a.model, meta: { ...a.context, durationMs: a.durationMs } };
    if (a.questions.length) answerTurn.questions = a.questions;
    if (a.usage) answerTurn.usage = a.usage;
    if (!a.ok && a.error) answerTurn.error = a.error;
    const existing = typeof body.chatId === "string" && body.chatId ? getChat(user.email, body.chatId) : null;
    const chat = existing ? appendTurns(user.email, existing.id, [userTurn, answerTurn], a.model) : createChat(user.email, { rangeKey: key, from: key === "custom" ? body.from ?? null : null, to: key === "custom" ? body.to ?? null : null, model: a.model, turns: [userTurn, answerTurn], now });
    chatId = chat?.id ?? null;
    chatTitle = chat?.title ?? null;
  } catch (e) {
    console.warn(`[cmo] chat not saved: ${(e as Error).message}`);
  }
  return NextResponse.json({ ...a, range: range.label, chatId, chatTitle }, { status: a.ok ? 200 : 502 });
}
