// Weekly check for a newer Claude model (owner request 2026-12-17;
// docs/DECISIONS.md #113): one read-only GET of the Anthropic models list
// (https://api.anthropic.com/v1/models), compared with the CMO model in
// config/assistant.json by src/lib/modelVersions.ts. Runs when the Sunday
// report is built (the same scheduler and send as the email), at most once
// every CHECK_EVERY_MS so previews do not call the API each time; the result
// is kept in the state table and shown on the host check. It never changes
// the configured model and never sends anything to the API beyond the GET.

import { getState, setState } from "@/lib/db";
import { cmoSettings } from "@/lib/cmo/ask";
import { newerInFamily, newerModelNotice, type ListedModel } from "@/lib/modelVersions";

export const MODEL_CHECK_STATE_KEY = "model_check:last";
export const CHECK_EVERY_MS = 6 * 24 * 60 * 60 * 1000;

export interface ModelCheck {
  at: string;
  configured: string;
  /** How many models the API listed (active and deprecated). */
  listed: number;
  /** The newest id in the configured family that sorts after it, or null. */
  newer: string | null;
  notice: string | null;
  /** Set when the API could not be read; the previous result, if any, still stands. */
  error?: string;
}

export function lastModelCheck(): ModelCheck | null {
  const raw = getState(MODEL_CHECK_STATE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ModelCheck;
  } catch {
    return null;
  }
}

/** Read the models list once (read-only); the configured model is compared with every page of results. */
export async function fetchModelCheck(now: Date = new Date(), fetchImpl: typeof fetch = fetch): Promise<ModelCheck> {
  const configured = cmoSettings().model;
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return { at: now.toISOString(), configured, listed: 0, newer: null, notice: null, error: "ANTHROPIC_API_KEY is not set" };
  const listed: ListedModel[] = [];
  try {
    let after: string | null = null;
    for (let page = 0; page < 10; page++) {
      const url = `https://api.anthropic.com/v1/models?limit=1000${after ? `&after_id=${encodeURIComponent(after)}` : ""}`;
      const res = await fetchImpl(url, { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return { at: now.toISOString(), configured, listed: 0, newer: null, notice: null, error: `models list answered ${res.status}: ${(await res.text()).slice(0, 160).replace(/\s+/g, " ")}` };
      const j = (await res.json()) as { data?: { id?: string; lifecycle?: string | null }[]; has_more?: boolean; last_id?: string | null };
      for (const m of j.data ?? []) if (typeof m.id === "string") listed.push({ id: m.id, lifecycle: m.lifecycle ?? null });
      if (!j.has_more || !j.last_id) break;
      after = j.last_id;
    }
  } catch (e) {
    return { at: now.toISOString(), configured, listed: 0, newer: null, notice: null, error: (e as Error).message };
  }
  const newer = newerInFamily(configured, listed);
  return { at: now.toISOString(), configured, listed: listed.length, newer, notice: newerModelNotice(configured, newer) };
}

/** The current check: the stored one when it is fresh and for the same configured model, else a new read (stored). On an API error the previous good result is kept, with the error noted. */
export async function modelCheck(now: Date = new Date(), fetchImpl: typeof fetch = fetch): Promise<ModelCheck> {
  const prev = lastModelCheck();
  const configured = cmoSettings().model;
  if (prev && !prev.error && prev.configured === configured && now.getTime() - Date.parse(prev.at) < CHECK_EVERY_MS) return prev;
  const fresh = await fetchModelCheck(now, fetchImpl);
  const result: ModelCheck = fresh.error && prev && prev.configured === configured ? { ...prev, error: fresh.error } : fresh;
  setState(MODEL_CHECK_STATE_KEY, JSON.stringify(result));
  return result;
}
