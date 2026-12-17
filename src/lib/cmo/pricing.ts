// The per-answer cost estimate (docs/DECISIONS.md #113, #114): dollars from
// the tokens the API reported and the prices in config/assistant.json
// pricingPerMillion. Import-free so tests/cmo.test.mjs loads it directly.

/** Dollars per million tokens; cacheWrite / cacheRead default to 1.25x and 0.1x of input when absent (Anthropic's general rule; Fable 5.2 reads are cheaper, so the config states them). */
export interface ModelPrice {
  input: number;
  output: number;
  cacheWrite?: number;
  cacheRead?: number;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** The estimated dollars for one answer; null when the model has no entry in pricingPerMillion. input_tokens is the uncached remainder; cache reads and writes are priced at the model's cache prices. */
export function estimateCostUsd(model: string, usage: TokenUsage, pricing: Record<string, ModelPrice>): number | null {
  const p = pricing[model] ?? pricing[model.replace(/-\d{8}$/, "")];
  if (!p) return null;
  const read = p.cacheRead ?? p.input * 0.1;
  const write = p.cacheWrite ?? p.input * 1.25;
  return (usage.inputTokens * p.input + usage.cacheReadTokens * read + usage.cacheWriteTokens * write + usage.outputTokens * p.output) / 1_000_000;
}
