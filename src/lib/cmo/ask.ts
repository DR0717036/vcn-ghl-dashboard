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
import { estimateCostUsd, type ModelPrice } from "./pricing";
import { buildCmoContext, cmoRequestMessages, cmoSystemBlocks, cmoSystemPrompt, extractQuestions, trimHistory, type ApiMessage, type BuiltContext } from "./context";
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
  /** On a failed answer: the text that had arrived before the error or the dropped connection, so it is not lost (saved to the chat and shown). */
  partialReply?: string;
  /** Tokens the API reported for this answer and the estimated cost from config/assistant.json pricingPerMillion (null when the model has no price there). */
  usage?: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costUsd: number | null };
}

interface CmoSettings {
  model: string;
  maxTokens: number;
  timeoutSeconds: number;
  /** How hard the model thinks before writing (low | medium | high | xhigh | max); thinking is always on for this model family and counts against maxTokens. */
  effort: CmoEffort;
  /** Dollars per million input / output tokens per model id, for the cost estimate only. */
  pricing: Record<string, ModelPrice>;
}
export type CmoEffort = "low" | "medium" | "high" | "xhigh" | "max";
const EFFORTS: readonly CmoEffort[] = ["low", "medium", "high", "xhigh", "max"];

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
  const effort: CmoEffort = EFFORTS.includes(raw.cmoEffort as CmoEffort) ? (raw.cmoEffort as CmoEffort) : "medium";
  const pricing: Record<string, ModelPrice> = {};
  const pr = raw.pricingPerMillion;
  if (pr && typeof pr === "object") {
    for (const [id, v] of Object.entries(pr as Record<string, unknown>)) {
      const o = v as { input?: unknown; output?: unknown; cacheWrite?: unknown; cacheRead?: unknown };
      if (typeof o?.input === "number" && typeof o?.output === "number" && o.input >= 0 && o.output >= 0) {
        pricing[id] = { input: o.input, output: o.output };
        if (typeof o.cacheWrite === "number" && o.cacheWrite >= 0) pricing[id].cacheWrite = o.cacheWrite;
        if (typeof o.cacheRead === "number" && o.cacheRead >= 0) pricing[id].cacheRead = o.cacheRead;
      }
    }
  }
  return { model: typeof raw.cmoModel === "string" && raw.cmoModel.trim() ? raw.cmoModel.trim() : base.model, maxTokens: int(raw.cmoMaxTokens, 2000, 64000, 16000), timeoutSeconds: int(raw.cmoTimeoutSeconds, 10, 600, 240), effort , pricing };
}

/** Chat history kept per request (characters), oldest turns dropped first. */
export const HISTORY_CHAR_BUDGET = 60_000;

/** Everything about to be sent, without sending it (the dry run the tests use, and the "what the CMO sees" note on the page). */
export function prepareCmo(range: DateRange, turns: ChatTurn[], now: Date = new Date()): { system: string; context: BuiltContext; messages: ApiMessage[] } {
  const system = cmoSystemPrompt(readCmoContext(), readBusinessJson());
  const context = buildCmoContext(cmoLiveInput(range, now));
  const history = trimHistory(
    turns.filter((t) => (t.role === "user" || t.role === "assistant") && typeof t.content === "string" && t.content.trim()).map((t) => ({ role: t.role, content: t.content.trim().slice(0, 20_000) })),
    HISTORY_CHAR_BUDGET,
  );
  // The live numbers ride on the first user turn as a cached block (decision #114), so the chat can continue without resending them in every turn's text and the API serves them from its prompt cache.
  const messages = cmoRequestMessages(range.label, context.json, history);
  return { system, context, messages };
}

/** Ask the CMO. `turns` is the chat so far, ending with the user's new message. */
export async function askCmo(range: DateRange, turns: ChatTurn[], fetchImpl: typeof fetch = fetch, now: Date = new Date(), onText?: (delta: string, total: string) => void): Promise<CmoAnswer> {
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
      // system and the first user block carry cache_control (two breakpoints); the conversation after them is uncached.
      body: JSON.stringify({ model: cfg.model, max_tokens: cfg.maxTokens, output_config: { effort: cfg.effort }, system: cmoSystemBlocks(system), messages, stream: true }),
      signal: AbortSignal.timeout(cfg.timeoutSeconds * 1000),
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300).replace(/[\r\n]+/g, " ");
      return { ok: false, reply: "", questions: [], error: `The Anthropic API answered ${res.status}: ${body}`, ...meta, durationMs: Date.now() - t0 };
    }
    const ev = await readMessageStream(res, onText);
    const usedModel = ev.model ?? cfg.model;
    const usage = { ...ev.usage, costUsd: estimateCostUsd(usedModel, ev.usage, cfg.pricing) };
    console.log(`[cmo] ${usedModel}: ${usage.inputTokens} uncached in + ${usage.cacheReadTokens} cache read + ${usage.cacheWriteTokens} cache written, ${usage.outputTokens} out, ${usage.costUsd === null ? "no price configured" : "≈ $" + usage.costUsd.toFixed(3)}, ${Math.round((Date.now() - t0) / 1000)} s, stop ${ev.stopReason ?? "?"}`);
    if (ev.error) return { ok: false, reply: "", questions: [], error: ev.endedEarly ? `The connection to the Anthropic API dropped mid-answer: ${ev.error}` : `The Anthropic API reported an error mid-answer: ${ev.error}`, partialReply: ev.text.trim() || undefined, ...meta, model: usedModel, usage, durationMs: Date.now() - t0 };
    if (ev.stopReason === "refusal") return { ok: false, reply: "", questions: [], error: `The model declined this request (${ev.refusalCategory ?? "no category"}${ev.refusalExplanation ? `: ${ev.refusalExplanation}` : ""}). Rephrase the question.`, ...meta, model: usedModel, usage, durationMs: Date.now() - t0, stopReason: ev.stopReason };
    const text = ev.text.trim();
    if (!text) return { ok: false, reply: "", questions: [], error: `The model returned no text (stop reason ${ev.stopReason ?? "unknown"}; content blocks: ${ev.blockTypes.join(", ") || "none"}). When the stop reason is max_tokens the model's thinking used the whole budget: raise cmoMaxTokens in config/assistant.json or lower cmoEffort.`, ...meta, durationMs: Date.now() - t0, stopReason: ev.stopReason };
    const cut = ev.stopReason === "max_tokens";
    return { ok: true, reply: cut ? `${text}\n\n_(The answer was cut off at ${cfg.maxTokens} tokens; raise cmoMaxTokens in config/assistant.json for longer answers.)_` : text, questions: extractQuestions(text), ...meta, model: usedModel, usage, durationMs: Date.now() - t0, stopReason: ev.stopReason };
  } catch (e) {
    const cause = (e as { cause?: { message?: string; code?: string } }).cause;
    const detail = cause?.code || cause?.message ? ` (${[cause?.code, cause?.message].filter(Boolean).join(": ")})` : "";
    const timedOut = (e as Error).name === "TimeoutError" || /abort/i.test((e as Error).message);
    return { ok: false, reply: "", questions: [], error: timedOut ? `The model did not answer within ${cfg.timeoutSeconds} seconds (cmoTimeoutSeconds in config/assistant.json). Try again or lower cmoEffort.` : `The Anthropic API call failed: ${(e as Error).message}${detail}. Try again; if it repeats, the server could not reach api.anthropic.com.`, ...meta, durationMs: Date.now() - t0 };
  }
}

export { estimateCostUsd, type ModelPrice };
