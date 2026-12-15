// READ-ONLY HTTP layer for Meta's Graph API (Marketing API).
//
// This module deliberately exposes GET only. Nothing in this application may
// send POST, PUT, PATCH, or DELETE to Meta (owner rule 2026-12-14, the same
// hard rule as for GHL). The access token travels in the Authorization
// header, never in a URL, so it cannot land in a log line.
//
// Verified against Meta's developer docs on 2026-12-14: the latest Graph API
// version (v27.0, config/marketing.json apiVersion), the insights edge and
// its parameters, the X-Business-Use-Case-Usage header and the throttling
// error codes (4, 17, 613, 80000, 80004).

import { getMetaEnv } from "@/lib/meta/env";
import { marketingConfig } from "@/lib/marketing/config";

const BASE_URL = "https://graph.facebook.com";

export type MetaErrorKind =
  | "permission" // 401/403, or OAuth error codes 190 / 10 / 200-299
  | "not_found"
  | "bad_request"
  | "rate_limited" // throttled by Meta: stop the run and resume later
  | "server"
  | "network"
  | "other";

export interface MetaOk<T> {
  ok: true;
  status: number;
  data: T;
}
export interface MetaErr {
  ok: false;
  status: number | null;
  kind: MetaErrorKind;
  error: string;
  code?: number;
  subcode?: number;
  /** When Meta says how long until access returns (minutes), from the usage header or the error. */
  waitMinutes?: number;
}
export type MetaResult<T> = MetaOk<T> | MetaErr;

type Query = Record<string, string | number | boolean | undefined>;

/** The last X-Business-Use-Case-Usage snapshot seen (per usage type), for the Mapping page and the sync's own pacing. */
export interface UsageEntry {
  type: string;
  callCount: number;
  totalCputime: number;
  totalTime: number;
  estimatedTimeToRegainAccess: number;
  seenAt: string;
}
let lastUsage: UsageEntry[] = [];
export function metaUsage(): UsageEntry[] {
  return lastUsage;
}
/** The highest usage percentage seen on the last response (0 when no header came back). */
export function metaUsagePeak(): number {
  return lastUsage.reduce((m, u) => Math.max(m, u.callCount, u.totalCputime, u.totalTime), 0);
}

// --- gentle client-side pacing: one request every 250 ms at most --------------
const MIN_GAP_MS = 250;
let lastSlotAt = 0;
let queue: Promise<void> = Promise.resolve();
function takeSlot(): Promise<void> {
  const next = queue.then(async () => {
    const wait = lastSlotAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastSlotAt = Date.now();
  });
  queue = next.catch(() => undefined);
  return next;
}
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function backoffMs(attempt: number): number {
  return Math.min(8000, 500 * 2 ** attempt);
}

function describeFetchError(err: unknown): string {
  const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  const cause = e.cause?.code ?? e.cause?.message;
  if (e.name === "TimeoutError" || e.name === "AbortError") return "timed out waiting for Meta to respond";
  return cause ? `${e.message} (${cause})` : String(e.message ?? err);
}

function parseUsageHeader(res: Response): void {
  const raw = res.headers.get("x-business-use-case-usage");
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as Record<string, { type?: string; call_count?: number; total_cputime?: number; total_time?: number; estimated_time_to_regain_access?: number }[]>;
    const now = new Date().toISOString();
    const out: UsageEntry[] = [];
    for (const entries of Object.values(parsed)) {
      for (const u of entries ?? []) {
        out.push({ type: u.type ?? "unknown", callCount: Number(u.call_count ?? 0), totalCputime: Number(u.total_cputime ?? 0), totalTime: Number(u.total_time ?? 0), estimatedTimeToRegainAccess: Number(u.estimated_time_to_regain_access ?? 0), seenAt: now });
      }
    }
    if (out.length > 0) lastUsage = out;
  } catch {
    // an unexpected header shape is not worth failing a request over
  }
}

const THROTTLE_CODES = new Set([4, 17, 32, 613, 80000, 80003, 80004, 80009, 80014]);

interface GraphError {
  error?: { message?: string; type?: string; code?: number; error_subcode?: number; fbtrace_id?: string; error_user_msg?: string };
}

function classify(status: number, body: GraphError): { kind: MetaErrorKind; code?: number; subcode?: number } {
  const code = body.error?.code;
  const subcode = body.error?.error_subcode;
  if (code !== undefined && THROTTLE_CODES.has(code)) return { kind: "rate_limited", code, subcode };
  if (status === 429) return { kind: "rate_limited", code, subcode };
  if (status === 401 || status === 403 || code === 190 || code === 10 || (code !== undefined && code >= 200 && code <= 299)) return { kind: "permission", code, subcode };
  if (status === 404 || code === 803) return { kind: "not_found", code, subcode };
  if (status === 400 || code === 100 || code === 3018) return { kind: "bad_request", code, subcode };
  if (status >= 500 || code === 1 || code === 2) return { kind: "server", code, subcode };
  return { kind: "other", code, subcode };
}

/** Trim an error body to something short and human-readable, without echoing any token. */
function summarize(body: GraphError, text: string): string {
  const msg = body.error?.error_user_msg ?? body.error?.message;
  const s = typeof msg === "string" && msg.trim() ? msg.trim() : text.trim() || "(empty response body)";
  return s.replace(/access_token=[^&\s]+/gi, "access_token=…").slice(0, 300);
}

/**
 * Perform one GET against the Graph API with pacing, retries on 5xx/network
 * errors, and a structured result. Never throws for HTTP errors. Throttling
 * (code 4/17/613/80000…) is NOT retried here: the caller stops its run and
 * resumes on a later cycle, which is what Meta asks for.
 */
export async function metaGet<T>(pathname: string, query: Query = {}): Promise<MetaResult<T>> {
  const { token } = getMetaEnv();
  const version = marketingConfig().apiVersion;
  const url = new URL(`/${version}/${pathname.replace(/^\/+/, "")}`, BASE_URL);
  for (const [key, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(key, String(value));

  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await takeSlot();
    let res: Response;
    try {
      res = await fetch(url, { method: "GET", headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(90_000) });
    } catch (err) {
      if (attempt < maxAttempts) {
        await sleep(backoffMs(attempt));
        continue;
      }
      return { ok: false, status: null, kind: "network", error: `Could not reach Meta: ${describeFetchError(err)}` };
    }
    parseUsageHeader(res);
    const text = await res.text();
    let body: GraphError & Record<string, unknown> = {};
    try {
      body = JSON.parse(text) as GraphError & Record<string, unknown>;
    } catch {
      if (res.ok) return { ok: false, status: res.status, kind: "other", error: "Meta returned a non-JSON body" };
    }
    if (res.ok && !body.error) return { ok: true, status: res.status, data: body as unknown as T };
    const c = classify(res.status, body);
    const retryable = c.kind === "server" && attempt < maxAttempts;
    if (retryable) {
      await sleep(backoffMs(attempt));
      continue;
    }
    const waitMinutes = c.kind === "rate_limited" ? Math.max(1, ...lastUsage.map((u) => u.estimatedTimeToRegainAccess)) : undefined;
    return { ok: false, status: res.status, kind: c.kind, code: c.code, subcode: c.subcode, waitMinutes, error: `HTTP ${res.status}${c.code !== undefined ? ` (code ${c.code}${c.subcode !== undefined ? `/${c.subcode}` : ""})` : ""}: ${summarize(body, text)}` };
  }
  return { ok: false, status: null, kind: "other", error: "Gave up after retries" };
}
