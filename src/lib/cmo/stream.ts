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
}

/** Read a Messages API event stream to the end: the text deltas joined, the model, the stop reason, any error event. */
export async function readMessageStream(res: Response): Promise<StreamOutcome> {
  const out: StreamOutcome = { text: "", model: null, stopReason: undefined, blockTypes: [], error: null, refusalCategory: null, refusalExplanation: null };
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
      const m = j.message as { model?: string } | undefined;
      if (m?.model) out.model = m.model;
    } else if (type === "content_block_start") {
      const b = j.content_block as { type?: string } | undefined;
      if (b?.type) out.blockTypes.push(b.type);
    } else if (type === "content_block_delta") {
      const d = j.delta as { type?: string; text?: string } | undefined;
      if (d?.type === "text_delta" && typeof d.text === "string") out.text += d.text;
    } else if (type === "message_delta") {
      const d = j.delta as { stop_reason?: string; stop_details?: { category?: string | null; explanation?: string | null } | null } | undefined;
      if (d?.stop_reason) out.stopReason = d.stop_reason;
      if (d?.stop_details) {
        out.refusalCategory = d.stop_details.category ?? null;
        out.refusalExplanation = d.stop_details.explanation ?? null;
      }
    } else if (type === "error") {
      const e = j.error as { type?: string; message?: string } | undefined;
      out.error = `${e?.type ?? "error"}: ${e?.message ?? "unknown"}`;
    }
  };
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
  buf += decoder.decode();
  if (buf.trim()) handle(buf);
  return out;
}
