// Marketing targets (owner request 2026-12-17; docs/DECISIONS.md #110):
// the target cost per submission and the target cost per won (Veteran, Army)
// an admin enters under Settings > Marketing targets, kept in the dashboard's
// own SQLite table marketing_targets. Until a target is set, the page uses a
// provisional threshold (the trailing median per account x a factor, both in
// config/marketing-business.json) and says so. Reads and writes the local
// cache only; never GHL or Meta.

import { getDb } from "@/lib/db";

export type TargetKey = "cps" | "cpwVeteran" | "cpwArmy";
export const TARGET_KEYS: TargetKey[] = ["cps", "cpwVeteran", "cpwArmy"];
export const TARGET_LABELS: Record<TargetKey, string> = { cps: "Target cost per submission", cpwVeteran: "Target cost per won · Veteran", cpwArmy: "Target cost per won · Army" };
const DB_KEY: Record<TargetKey, string> = { cps: "cps", cpwVeteran: "cpw_veteran", cpwArmy: "cpw_army" };

export interface Targets {
  cps: number | null;
  cpwVeteran: number | null;
  cpwArmy: number | null;
  /** Last change (ISO) and who made it; null when nothing was ever set. */
  updatedAt: string | null;
  updatedBy: string | null;
}

/** The targets as set (null = not set). */
export function readTargets(): Targets {
  const rows = getDb().prepare(`SELECT key, value, updated_at, updated_by FROM marketing_targets`).all() as unknown as { key: string; value: number | null; updated_at: string; updated_by: string | null }[];
  const out: Targets = { cps: null, cpwVeteran: null, cpwArmy: null, updatedAt: null, updatedBy: null };
  for (const r of rows) {
    const k = (Object.keys(DB_KEY) as TargetKey[]).find((x) => DB_KEY[x] === r.key);
    if (k) out[k] = typeof r.value === "number" && Number.isFinite(r.value) && r.value > 0 ? r.value : null;
    if (!out.updatedAt || r.updated_at > out.updatedAt) {
      out.updatedAt = r.updated_at;
      out.updatedBy = r.updated_by;
    }
  }
  return out;
}

/** Validate one posted value: a positive dollar amount, or null to clear. */
export function parseTargetValue(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[$,\s]/g, "")) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) throw new Error("A target must be a dollar amount above 0 (leave it blank to clear it).");
  return Math.round(n * 100) / 100;
}

/** Save the given targets (null clears one); returns the targets as stored. */
export function saveTargets(values: Partial<Record<TargetKey, number | null>>, by: string, now: Date = new Date()): Targets {
  const db = getDb();
  const up = db.prepare(`INSERT INTO marketing_targets (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`);
  for (const k of TARGET_KEYS) if (k in values) up.run(DB_KEY[k], values[k] ?? null, now.toISOString(), by);
  return readTargets();
}
