// A reader for the Anthropic Messages API event stream (docs/DECISIONS.md
// #109): joins the text deltas, keeps the model, the stop reason and any
// refusal details, and surfaces an error event. Pure and import-free so
// tests/cmo.test.mjs loads it directly. The CMO call streams so bytes keep
// flowing while the model thinks (a silent non-streaming call was reset at
// 60 seconds in testing).

export interface StreamOutcome {
  text: string;
  model: string | null;
  stopReason: string | undefined;
  blockTypes: string[];
  error: string | null;
  refusalCategory: string | null;
  refusalExplanation: string | null;
  /** True when the connection dropped before the end event; `text` holds what arrived. */
  endedEarly?: boolean;
  /** Token usage from message_start (input) and the last message_delta (output); cache reads and writes are input tokens priced apart, kept here for the estimate. */
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
}

/**
 * Read a Messages API event stream to the end: the text deltas joined, the model, the stop reason, any error event.
 * `onText` is called with each text delta as it arrives (the route forwards it to the browser). A stream that drops
 * before the end (network reset, timeout) does not throw: the text so far is kept and `error` says the stream ended early.
 */
export async function readMessageStream(res: Response, onText?: (delta: string, total: string) => void): Promise<StreamOutcome> {
  const out: StreamOutcome = { text: "", model: null, stopReason: undefined, blockTypes: [], error: null, refusalCategory: null, refusalExplanation: null, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } };
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  if (!res.body) {
    out.error = "empty response body";
    return out;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const handle = (raw: string) => {
    const dataLines = raw
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim());
    if (dataLines.length === 0) return;
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(dataLines.join("")) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = j.type as string | undefined;
    if (type === "message_start") {
      const m = j.message as { model?: string; usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } } | undefined;
      if (m?.model) out.model = m.model;
      if (m?.usage) {
        out.usage.inputTokens = num(m.usage.input_tokens);
        out.usage.cacheReadTokens = num(m.usage.cache_read_input_tokens);
        out.usage.cacheWriteTokens = num(m.usage.cache_creation_input_tokens);
        out.usage.outputTokens = num(m.usage.output_tokens);
      }
    } else if (type === "content_block_start") {
      const b = j.content_block as { type?: string } | undefined;
      if (b?.type) out.blockTypes.push(b.type);
    } else if (type === "content_block_delta") {
      const d = j.delta as { type?: string; text?: string } | undefined;
      if (d?.type === "text_delta" && typeof d.text === "string") {
        out.text += d.text;
        onText?.(d.text, out.text);
      }
    } else if (type === "message_delta") {
      const d = j.delta as { stop_reason?: string; stop_details?: { category?: string | null; explanation?: string | null } | null } | undefined;
      if (d?.stop_reason) out.stopReason = d.stop_reason;
      const u = j.usage as { output_tokens?: number; input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } | undefined;
      if (u) {
        if (typeof u.output_tokens === "number") out.usage.outputTokens = u.output_tokens;
        if (typeof u.input_tokens === "number") out.usage.inputTokens = u.input_tokens;
        if (typeof u.cache_read_input_tokens === "number") out.usage.cacheReadTokens = u.cache_read_input_tokens;
        if (typeof u.cache_creation_input_tokens === "number") out.usage.cacheWriteTokens = u.cache_creation_input_tokens;
      }
      if (d?.stop_details) {
        out.refusalCategory = d.stop_details.category ?? null;
        out.refusalExplanation = d.stop_details.explanation ?? null;
      }
    } else if (type === "error") {
      const e = j.error as { type?: string; message?: string } | undefined;
      out.error = `${e?.type ?? "error"}: ${e?.message ?? "unknown"}`;
    }
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        handle(buf.slice(0, idx));
        buf = buf.slice(idx + 2);
      }
    }
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; message?: string } };
    const detail = err.cause?.code || err.cause?.message ? ` (${[err.cause?.code, err.cause?.message].filter(Boolean).join(": ")})` : "";
    out.error = `the stream ended early after ${out.text.length} characters: ${err.name === "TimeoutError" ? "timed out" : err.message}${detail}`;
    out.endedEarly = true;
    return out;
  }
  buf += decoder.decode();
  if (buf.trim()) handle(buf);
  return out;
}
