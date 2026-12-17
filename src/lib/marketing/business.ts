// config/marketing-business.json, typed and defaulted (owner requests
// 2026-12-16 and 2026-12-17; docs/DECISIONS.md #108, #110): the dollars VCN
// earns per won by lead type, the funder (NGT), the day its spend starts
// counting and what it earns per Veteran won, the day per-ad attribution
// became complete, the lead-type rule (pipeline first, tags as the
// fallback), the rep commission the CMO nets out, and every threshold the
// page judges ads by. Read on every call so an edit needs no restart.
// Nothing here calls GHL or Meta.

import fs from "node:fs";
import path from "node:path";
import type { ConfidenceRule, FatigueRule, TagRule } from "@/lib/marketing/rules";
import type { Side } from "@/lib/marketing/split";

export interface BusinessThresholds {
  /** Match rate (GHL leads / Meta leads) under this = "tracking gap". */
  trackingGapBelow: number;
  confidence: ConfidenceRule;
  /** Ad rows under this spend collapse into one "small tests" row. */
  smallTestSpend: number;
  cohortMaturingDays: number;
  newAdDays: number;
  trailingDays: number;
  provisionalFactor: number;
  flagSpendMultiple: number;
  fatigue: FatigueRule & { windowDays: number };
}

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
    /** What the funder earns per won, by lead type (null = does not earn on that side). */
    earnsPerWon: Record<Side, number | null>;
  };
  /** First day (YYYY-MM-DD) every new lead carried its Meta ad ids; null when unknown. */
  attributionCompleteFrom: string | null;
  leadTypes: TagRule;
  economics: { repCommissionPerWon: number };
  thresholds: BusinessThresholds;
  lostRule: string;
}

const FILE = path.join(process.cwd(), "config", "marketing-business.json");
let cache: { mtime: number; cfg: BusinessConfig } | null = null;

const money = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : d);
const moneyOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const num = (v: unknown, d: number, lo = 0, hi = Number.POSITIVE_INFINITY) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : d);
const tags = (v: unknown, d: string[]): string[] => {
  const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim().toLowerCase()) : [];
  return list.length ? list : d;
};
const sides = (v: unknown): Side[] => (Array.isArray(v) ? v.filter((x): x is Side => x === "army" || x === "veteran") : []);
const day = (v: unknown, d: string | null): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) && !Number.isNaN(Date.parse(v.trim())) ? v.trim() : d);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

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
  const ev = obj(raw.enrollmentValue);
  const funder = obj(raw.funder);
  const earns = sides(funder.earnsFrom);
  const epw = obj(funder.earnsPerWon);
  const lt = obj(raw.leadTypes);
  const eco = obj(raw.economics);
  const th = obj(raw.thresholds);
  const conf = obj(th.confidence);
  const fat = obj(th.fatigue);
  const lost = obj(raw.lost);
  const cfg: BusinessConfig = {
    enrollmentValue: { veteran: money(ev.veteran, 1500), army: money(ev.army, 1160) },
    funder: {
      name: typeof funder.name === "string" && funder.name.trim() ? funder.name.trim() : "NGT",
      since: day(funder.since, "2026-07-20") as string,
      covers: typeof funder.covers === "string" && funder.covers.trim() ? funder.covers.trim() : "all ad accounts",
      earnsFrom: earns.length ? earns : ["veteran"],
      earnsPerWon: { veteran: moneyOrNull(epw.veteran), army: moneyOrNull(epw.army) },
    },
    attributionCompleteFrom: day(raw.attributionCompleteFrom, null),
    leadTypes: { army: tags(lt.army, ["army"]), veteran: tags(lt.veteran, ["veteran"]) },
    economics: { repCommissionPerWon: money(eco.repCommissionPerWon, 250) },
    thresholds: {
      trackingGapBelow: num(th.trackingGapBelow, 0.7, 0, 1),
      confidence: { minSubmissions: num(conf.minSubmissions, 10), minWon: num(conf.minWon, 5) },
      smallTestSpend: num(th.smallTestSpend, 20),
      cohortMaturingDays: num(th.cohortMaturingDays, 45),
      newAdDays: num(th.newAdDays, 30),
      trailingDays: num(th.trailingDays, 90, 1),
      provisionalFactor: num(th.provisionalFactor, 1.5, 0.01),
      flagSpendMultiple: num(th.flagSpendMultiple, 2, 0.01),
      fatigue: { frequencyAbove: num(fat.frequencyAbove, 3), ctrDropPct: num(fat.ctrDropPct, 30, 0, 100), windowDays: num(fat.windowDays, 7, 1) },
    },
    lostRule: typeof lost.rule === "string" && lost.rule.trim() ? lost.rule.trim() : "opportunity status = lost",
  };
  cache = { mtime, cfg };
  return cfg;
}

/** The sentence every per-ad table carries about when attribution became complete. */
export function attributionNote(biz: BusinessConfig = businessConfig()): string {
  if (!biz.attributionCompleteFrom) return "Per-ad attribution covers leads that arrived with Meta ad ids; earlier leads arrived via Zapier or manual upload without ad IDs.";
  const d = new Date(`${biz.attributionCompleteFrom}T12:00:00Z`);
  const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return `Per-ad attribution complete from ${label}; earlier leads arrived via Zapier or manual upload without ad IDs.`;
}
