// POST /api/admin/cmo/ask  { messages: [{role, content}], range, from?, to?, dryRun?, chatId?, title? }
// A real ask answers as a newline-delimited JSON stream from the first byte
// (decision #115): {type:"start"}, a {type:"ping"} heartbeat every 10 seconds
// while the model thinks, {type:"delta", text} as the answer arrives, then one
// {type:"done", ...the answer} frame. The exchange is saved to the chat before
// the done frame whether or not the browser is still listening, with whatever
// partial text arrived when the model call failed. dryRun: "stream" exercises
// the same framing with a canned answer and no model call (tests).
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
import { askCmo, prepareCmo, type ChatTurn, type CmoAnswer } from "@/lib/cmo/ask";
import { requireCmoAdmin } from "@/lib/cmo/guard";
import { CMO_CONTEXT_CAP } from "@/lib/cmo/context";
import { HEARTBEAT_MS, encodeFrame } from "@/lib/cmo/ndjson";
import { appendTurns, createChat, getChat, type StoredTurn } from "@/lib/cmo/chats";

export const dynamic = "force-dynamic";
// Not a platform limit on Railway, but where one applies (Vercel-style hosts) the answer may take a few minutes.
export const maxDuration = 300;

const STREAM_HEADERS = { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no", connection: "keep-alive" };

/** Hashes of the two cached blocks (the system prompt and the live-numbers turn) and the cache_control flags, so a test can prove two builds in the same sync cycle are byte-identical (decision #114). */
function cacheFingerprint(p: ReturnType<typeof prepareCmo>): { system: string; liveNumbers: string; liveChars: number; systemCached: boolean; liveCached: boolean; laterTurnsCached: number } {
  const sha = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 16);
  const first = p.messages[0];
  const liveBlock = Array.isArray(first.content) ? first.content[0] : null;
  const later = p.messages.slice(1).filter((m) => Array.isArray(m.content) && m.content.some((b) => b.cache_control)).length;
  return { system: sha(p.system), liveNumbers: sha(liveBlock?.text ?? ""), liveChars: liveBlock?.text.length ?? 0, systemCached: true, liveCached: Boolean(liveBlock?.cache_control), laterTurnsCached: later };
}

export async function POST(req: Request): Promise<Response> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  let body: { messages?: ChatTurn[]; range?: string; from?: string; to?: string; dryRun?: boolean | "stream"; chatId?: string; title?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "The request body must be JSON." }, { status: 400 });
  }
  const key: RangeKey = isRangeKey(body.range) ? body.range : "this_month";
  const now = new Date();
  const range = resolveRange(key, now, { from: body.from, to: body.to });
  const turns = Array.isArray(body.messages) ? body.messages : [];
  if (body.dryRun === true) {
    const p = prepareCmo(range, turns, now);
    return NextResponse.json({ ok: true, dryRun: true, range: range.label, cap: CMO_CONTEXT_CAP, context: { chars: p.context.chars, adLimit: p.context.adLimit, adsListed: p.context.adsListed, adsSummarised: p.context.adsSummarised, truncated: p.context.truncated }, systemChars: p.system.length, turns: p.messages.length, cache: cacheFingerprint(p) });
  }
  if (turns.length === 0 || turns[turns.length - 1].role !== "user") return NextResponse.json({ ok: false, error: "Send the chat so far, ending with your message." }, { status: 400 });
  const streamDry = body.dryRun === "stream";
  const asked = turns[turns.length - 1];
  const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 200) : "Question";
  const chatIdIn = typeof body.chatId === "string" && body.chatId ? body.chatId : null;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start: async (controller) => {
      let open = true;
      const write = (frame: Record<string, unknown>) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(encodeFrame(frame)));
        } catch {
          open = false; // the browser went away; the model call and the save carry on
        }
      };
      const t0 = Date.now();
      write({ type: "start", chatId: chatIdIn, range: range.label });
      const beat = setInterval(() => write({ type: "ping", t: Math.round((Date.now() - t0) / 1000) }), HEARTBEAT_MS);
      try {
        const a: CmoAnswer = streamDry ? await cannedAnswer((d) => write({ type: "delta", text: d })) : await askCmo(range, turns, fetch, now, (d) => write({ type: "delta", text: d }));
        // Save the exchange to the admin's chat (their own chats only; a chatId that is not theirs starts a new chat rather than touching anyone else's).
        // Saved before the done frame, so a browser that dropped out still finds the answer, or the partial text, in its chat list.
        let chatId: string | null = null;
        let chatTitle: string | null = null;
        if (!streamDry) {
          try {
            const userTurn: StoredTurn = { role: "user", content: asked.content, at: now.toISOString(), title };
            const answerTurn: StoredTurn = { role: "assistant", content: a.ok ? a.reply : (a.partialReply ?? ""), at: new Date().toISOString(), title, model: a.model, meta: { ...a.context, durationMs: a.durationMs } };
            if (a.questions.length) answerTurn.questions = a.questions;
            if (a.usage) answerTurn.usage = a.usage;
            if (!a.ok && a.error) answerTurn.error = a.error;
            if (!a.ok && a.partialReply) answerTurn.partial = true;
            const existing = chatIdIn ? getChat(user.email, chatIdIn) : null;
            const chat = existing
              ? appendTurns(user.email, existing.id, [userTurn, answerTurn], a.model)
              : createChat(user.email, { rangeKey: key, from: key === "custom" ? (body.from ?? null) : null, to: key === "custom" ? (body.to ?? null) : null, model: a.model, turns: [userTurn, answerTurn] });
            chatId = chat?.id ?? null;
            chatTitle = chat?.title ?? null;
          } catch (e) {
            console.warn(`[cmo] chat not saved: ${(e as Error).message}`);
          }
        }
        write({ type: "done", ...a, range: range.label, chatId, chatTitle, dryRun: streamDry || undefined });
      } catch (e) {
        write({ type: "done", ok: false, reply: "", questions: [], error: `The CMO route failed: ${(e as Error).message}`, range: range.label, chatId: chatIdIn, chatTitle: null });
      } finally {
        clearInterval(beat);
        open = false;
        try {
          controller.close();
        } catch {
          /* already closed by the client */
        }
      }
    },
  });
  return new Response(stream, { status: 200, headers: STREAM_HEADERS });
}

/** A canned answer for dryRun: "stream": the same frames as a real one, a short pause between words, no model call, nothing saved. */
async function cannedAnswer(onText: (delta: string) => void): Promise<CmoAnswer> {
  const words = "## Dry run\n\nThis is a **canned** answer streamed in pieces; no model was called and nothing was saved.\n\n## Questions for you\n\n- Q: Is the stream readable?".split(" ");
  let text = "";
  for (const w of words) {
    const d = (text ? " " : "") + w;
    text += d;
    onText(d);
    await new Promise((r) => setTimeout(r, 15));
  }
  return { ok: true, reply: text, questions: ["Is the stream readable?"], model: "dry-run", context: { chars: 0, adLimit: 0, adsListed: 0, adsSummarised: 0, truncated: false }, systemChars: 0, durationMs: 0, stopReason: "end_turn" };
}
