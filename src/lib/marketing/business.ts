// config/marketing-business.json, typed and defaulted (owner request
// 2026-12-16; docs/DECISIONS.md #108): the dollars VCN earns per won by lead
// type, the funder (NGT) and the day its spend starts counting, and the tags
// that make a contact an Army or a Veteran lead. Read on every call so an edit
// needs no restart. Nothing here calls GHL or Meta.

import fs from "node:fs";
import path from "node:path";
import type { LeadTypeRule, Side } from "@/lib/marketing/split";

export interface BusinessConfig {
  /** Dollars VCN earns per won opportunity, by lead type. */
  enrollmentValue: Record<Side, number>;
  funder: {
    name: string;
    /** First day (YYYY-MM-DD) the funder's spend is counted. */
    since: string;
    covers: string;
    /** Lead types whose outcomes earn for the funder. */
    earnsFrom: Side[];
  };
  leadTypes: LeadTypeRule;
  lostRule: string;
}

const FILE = path.join(process.cwd(), "config", "marketing-business.json");
let cache: { mtime: number; cfg: BusinessConfig } | null = null;

const money = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : d);
const tags = (v: unknown, d: string[]): string[] => {
  const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim().toLowerCase()) : [];
  return list.length ? list : d;
};
const sides = (v: unknown): Side[] => (Array.isArray(v) ? v.filter((x): x is Side => x === "army" || x === "veteran") : []);
const day = (v: unknown, d: string) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) && !Number.isNaN(Date.parse(v.trim())) ? v.trim() : d);

export function businessConfig(): BusinessConfig {
  let mtime = 0;
  try {
    mtime = fs.statSync(FILE).mtimeMs;
  } catch {
    mtime = 0;
  }
  if (cache && cache.mtime === mtime) return cache.cfg;
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(fs.readFileSync(FILE, "utf8")) as Record<string, unknown>;
  } catch {
    raw = {};
  }
  const ev = (raw.enrollmentValue ?? {}) as Record<string, unknown>;
  const funder = (raw.funder ?? {}) as Record<string, unknown>;
  const lt = (raw.leadTypes ?? {}) as Record<string, unknown>;
  const lost = (raw.lost ?? {}) as Record<string, unknown>;
  const earns = sides(funder.earnsFrom);
  const cfg: BusinessConfig = {
    enrollmentValue: { veteran: money(ev.veteran, 1500), army: money(ev.army, 1160) },
    funder: {
      name: typeof funder.name === "string" && funder.name.trim() ? funder.name.trim() : "NGT",
      since: day(funder.since, "2026-07-20"),
      covers: typeof funder.covers === "string" && funder.covers.trim() ? funder.covers.trim() : "all ad accounts",
      earnsFrom: earns.length ? earns : ["veteran"],
    },
    leadTypes: { army: tags(lt.army, ["army"]), veteran: tags(lt.veteran, ["veteran"]) },
    lostRule: typeof lost.rule === "string" && lost.rule.trim() ? lost.rule.trim() : "opportunity status = lost",
  };
  cache = { mtime, cfg };
  return cfg;
}
