// One CMO answer from the Anthropic Messages API (docs/DECISIONS.md #109):
// the system prompt (voice, rules, config/cmo-context.md and
// config/marketing-business.json), the live numbers for the range as the
// first user turn, then the chat so far. The model is given no tools, so it
// can only write; it cannot reach Meta, GHL or this dashboard. The key is
// ANTHROPIC_API_KEY from .env, never logged. Settings: config/assistant.json
// (model; cmoMaxTokens, cmoEffort and cmoTimeoutSeconds for this mode).
// Raw HTTP like the weekly narrative (no SDK dependency; CLAUDE.md keeps
// dependencies minimal). Server-only.

import fs from "node:fs";
import path from "node:path";
import type { DateRange } from "@/lib/dates";
import { assistantConfig } from "@/lib/weeklyReport/narrative";
import { buildCmoContext, cmoSystemPrompt, extractQuestions, trimHistory, type BuiltContext } from "./context";
import { cmoLiveInput } from "./data";
import { readMessageStream } from "./stream";
import { readBusinessJson, readCmoContext } from "./memory";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface CmoAnswer {
  ok: boolean;
  reply: string;
  questions: string[];
  model: string;
  error?: string;
  context: Pick<BuiltContext, "chars" | "adLimit" | "adsListed" | "adsSummarised" | "truncated">;
  systemChars: number;
  durationMs: number;
  stopReason?: string;
}

interface CmoSettings {
  model: string;
  maxTokens: number;
  timeoutSeconds: number;
  /** How hard the model thinks before writing (low | medium | high); thinking is always on for this model family and counts against maxTokens. */
  effort: "low" | "medium" | "high";
}

/** config/assistant.json: the shared model; cmoMaxTokens (default 16000: the model thinks before it writes and both count), cmoEffort (default medium) and cmoTimeoutSeconds (default 240) for this mode. */
export function cmoSettings(): CmoSettings {
  const base = assistantConfig();
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(fs.readFileSync(path.join(process.cwd(), "config", "assistant.json"), "utf8")) as Record<string, unknown>;
  } catch {
    raw = {};
  }
  const int = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
  const effort = raw.cmoEffort === "low" || raw.cmoEffort === "high" ? raw.cmoEffort : "medium";
  return { model: typeof raw.cmoModel === "string" && raw.cmoModel.trim() ? raw.cmoModel.trim() : base.model, maxTokens: int(raw.cmoMaxTokens, 2000, 64000, 16000), timeoutSeconds: int(raw.cmoTimeoutSeconds, 10, 600, 240), effort };
}

/** Chat history kept per request (characters), oldest turns dropped first. */
export const HISTORY_CHAR_BUDGET = 60_000;

/** Everything about to be sent, without sending it (the dry run the tests use, and the "what the CMO sees" note on the page). */
export function prepareCmo(range: DateRange, turns: ChatTurn[], now: Date = new Date()): { system: string; context: BuiltContext; messages: ChatTurn[] } {
  const system = cmoSystemPrompt(readCmoContext(), readBusinessJson());
  const context = buildCmoContext(cmoLiveInput(range, now));
  const history = trimHistory(
    turns.filter((t) => (t.role === "user" || t.role === "assistant") && typeof t.content === "string" && t.content.trim()).map((t) => ({ role: t.role, content: t.content.trim().slice(0, 20_000) })),
    HISTORY_CHAR_BUDGET,
  );
  // The live numbers ride on the first user turn so the chat can continue without resending them in every turn's text.
  const first = `Live numbers for ${range.label} (JSON):\n${context.json}\n\nRead these; then answer my messages that follow.`;
  const messages: ChatTurn[] = [{ role: "user", content: first }, { role: "assistant", content: "Read. I have the live numbers for the range; ask away." }, ...history];
  // The API wants alternating roles starting with user; merge any run of same-role turns.
  const merged: ChatTurn[] = [];
  for (const m of messages) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) last.content += `\n\n${m.content}`;
    else merged.push({ ...m });
  }
  if (merged[merged.length - 1].role !== "user") merged.push({ role: "user", content: "Continue." });
  return { system, context, messages: merged };
}

/** Ask the CMO. `turns` is the chat so far, ending with the user's new message. */
export async function askCmo(range: DateRange, turns: ChatTurn[], fetchImpl: typeof fetch = fetch, now: Date = new Date()): Promise<CmoAnswer> {
  const t0 = Date.now();
  const cfg = cmoSettings();
  const { system, context, messages } = prepareCmo(range, turns, now);
  const meta = { context: { chars: context.chars, adLimit: context.adLimit, adsListed: context.adsListed, adsSummarised: context.adsSummarised, truncated: context.truncated }, systemChars: system.length, model: cfg.model };
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return { ok: false, reply: "", questions: [], error: "ANTHROPIC_API_KEY is not set on this server, so the CMO cannot answer. Add it to .env (locally) or the host's variables.", ...meta, durationMs: Date.now() - t0 };
  try {
    // Streamed so bytes keep flowing while the model thinks: a non-streaming call sat silent for a minute and the connection was reset at 60 s in testing.
    const res = await fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", accept: "text/event-stream" },
      // Thinking stays on (adaptive, the model's default; it cannot be switched off on this model family) and its tokens count against max_tokens, so the cap is generous and the effort explicit.
      body: JSON.stringify({ model: cfg.model, max_tokens: cfg.maxTokens, output_config: { effort: cfg.effort }, system, messages, stream: true }),
      signal: AbortSignal.timeout(cfg.timeoutSeconds * 1000),
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300).replace(/[\r\n]+/g, " ");
      return { ok: false, reply: "", questions: [], error: `The Anthropic API answered ${res.status}: ${body}`, ...meta, durationMs: Date.now() - t0 };
    }
    const ev = await readMessageStream(res);
    if (ev.error) return { ok: false, reply: "", questions: [], error: `The Anthropic API reported an error mid-answer: ${ev.error}`, ...meta, model: ev.model ?? cfg.model, durationMs: Date.now() - t0 };
    if (ev.stopReason === "refusal") return { ok: false, reply: "", questions: [], error: `The model declined this request (${ev.refusalCategory ?? "no category"}${ev.refusalExplanation ? `: ${ev.refusalExplanation}` : ""}). Rephrase the question.`, ...meta, model: ev.model ?? cfg.model, durationMs: Date.now() - t0, stopReason: ev.stopReason };
    const text = ev.text.trim();
    if (!text) return { ok: false, reply: "", questions: [], error: `The model returned no text (stop reason ${ev.stopReason ?? "unknown"}; content blocks: ${ev.blockTypes.join(", ") || "none"}). When the stop reason is max_tokens the model's thinking used the whole budget: raise cmoMaxTokens in config/assistant.json or lower cmoEffort.`, ...meta, durationMs: Date.now() - t0, stopReason: ev.stopReason };
    const cut = ev.stopReason === "max_tokens";
    return { ok: true, reply: cut ? `${text}\n\n_(The answer was cut off at ${cfg.maxTokens} tokens; raise cmoMaxTokens in config/assistant.json for longer answers.)_` : text, questions: extractQuestions(text), ...meta, model: ev.model ?? cfg.model, durationMs: Date.now() - t0, stopReason: ev.stopReason };
  } catch (e) {
    const cause = (e as { cause?: { message?: string; code?: string } }).cause;
    const detail = cause?.code || cause?.message ? ` (${[cause?.code, cause?.message].filter(Boolean).join(": ")})` : "";
    const timedOut = (e as Error).name === "TimeoutError" || /abort/i.test((e as Error).message);
    return { ok: false, reply: "", questions: [], error: timedOut ? `The model did not answer within ${cfg.timeoutSeconds} seconds (cmoTimeoutSeconds in config/assistant.json). Try again or lower cmoEffort.` : `The Anthropic API call failed: ${(e as Error).message}${detail}. Try again; if it repeats, the server could not reach api.anthropic.com.`, ...meta, durationMs: Date.now() - t0 };
  }
}
