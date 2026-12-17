// The Marketing page's judgement rules (owner request 2026-12-17;
// docs/DECISIONS.md #110), pure: no imports, no database, so
// tests/marketing-rules.test.mjs loads this file directly. The cache reads
// that feed them are in src/lib/marketing/outcomes.ts and byAd.ts.
//
//   leadTypeFrom        — a contact's type: the pipeline of its most recently
//                         updated live opportunity first, its tags only when it
//                         has no program opportunity, unknown when neither helps.
//   matchRateOf         — GHL leads / Meta leads for an ad; trackingGap below a cutoff.
//   confidenceOf        — "low" under N submissions or N wons.
//   provisionalThreshold— median x factor (the stand-in target until one is set).
//   cohortMaturing      — a lead cohort younger than N days is still maturing.
//   collapseSmallTests  — rows under a spend threshold fold into one row.
//   fatigueOf           — frequency above X and CTR down more than Y%.
//   disambiguateNames   — ads sharing a name get the last 4 of their id.

export type LeadType = "army" | "veteran" | "unknown";
export type TypeSource = "pipeline" | "tags" | "none";

export interface LiveOpp {
  pipelineId: string;
  /** ISO time GHL last updated the opportunity; null sorts oldest. */
  updatedAt: string | null;
}
export interface Pipelines {
  army: string;
  veteran: string;
}
export interface TagRule {
  army: string[];
  veteran: string[];
}
export interface TypeResult {
  type: LeadType;
  from: TypeSource;
  /** The tags carry both an Army and a Veteran marker (only matters when the type came from tags: then it is unknown). */
  taggedBoth: boolean;
}

/**
 * The pipeline-first rule. Among the contact's live opportunities in the two
 * program pipelines, the most recently updated decides: Army CA → army,
 * Veteran G.I. Bill → veteran. A contact with no program opportunity falls
 * back to its tags (army / veteran; both or neither = unknown). Opportunities
 * in any other pipeline do not count as a type.
 */
export function leadTypeFrom(opps: readonly LiveOpp[] | null | undefined, tags: readonly string[] | null | undefined, rule: TagRule, pipelines: Pipelines): TypeResult {
  const set = new Set((tags ?? []).map((t) => String(t).trim().toLowerCase()));
  const a = rule.army.some((t) => set.has(t));
  const v = rule.veteran.some((t) => set.has(t));
  const both = a && v;
  let best: LiveOpp | null = null;
  for (const o of opps ?? []) {
    if (o.pipelineId !== pipelines.army && o.pipelineId !== pipelines.veteran) continue;
    if (!best || (o.updatedAt ?? "") >= (best.updatedAt ?? "")) best = o;
  }
  if (best) return { type: best.pipelineId === pipelines.army ? "army" : "veteran", from: "pipeline", taggedBoth: both };
  if (both) return { type: "unknown", from: "tags", taggedBoth: true };
  if (a) return { type: "army", from: "tags", taggedBoth: false };
  if (v) return { type: "veteran", from: "tags", taggedBoth: false };
  return { type: "unknown", from: "none", taggedBoth: false };
}

// ---- match rate ----------------------------------------------------------------------------------

/** GHL leads carrying the ad's id divided by Meta's own lead count for the ad; null when Meta reports no lead (nothing to compare). */
export function matchRateOf(ghlLeads: number, metaLeads: number | null): number | null {
  if (metaLeads === null || !(metaLeads > 0)) return null;
  return ghlLeads / metaLeads;
}

/** A match rate under the cutoff (default 70%) is a tracking gap: the ad's leads are not reaching GHL with their ids, so its outcome figures cannot be judged. */
export function trackingGap(matchRate: number | null, below: number): boolean {
  return matchRate !== null && matchRate < below;
}

// ---- confidence ------------------------------------------------------------------------------------

export type Confidence = "low" | "ok";
export interface ConfidenceRule {
  minSubmissions: number;
  minWon: number;
}

/** "low" when the row has fewer submissions or fewer wons than the rule asks for. */
export function confidenceOf(submissions: number, won: number, rule: ConfidenceRule = { minSubmissions: 10, minWon: 5 }): Confidence {
  return submissions < rule.minSubmissions || won < rule.minWon ? "low" : "ok";
}

// ---- provisional targets -----------------------------------------------------------------------------

/** The median of a list (the mean of the middle two for an even count); null for an empty list. Non-finite values are ignored. */
export function median(values: readonly number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** Until a target is set: the trailing median x the factor (default 1.5); null when there is nothing to take a median of. */
export function provisionalThreshold(values: readonly number[], factor = 1.5): number | null {
  const m = median(values);
  return m === null ? null : m * factor;
}

export type ThresholdSource = "target" | "provisional" | "none";
export interface Threshold {
  value: number | null;
  source: ThresholdSource;
  /** How many values the provisional median rests on (0 for a set target). */
  sample: number;
  /** Decision #116: true when a provisional value was brought down to the cap (revenue per won minus the rep commission); `uncapped` keeps the median × factor it would have been. */
  capped?: boolean;
  uncapped?: number;
  cap?: number;
}

/** The target when the admin set one; else the provisional threshold from the trailing values; else none. */
export function effectiveThreshold(target: number | null | undefined, trailingValues: readonly number[], factor = 1.5): Threshold {
  if (typeof target === "number" && Number.isFinite(target) && target > 0) return { value: target, source: "target", sample: 0 };
  const p = provisionalThreshold(trailingValues, factor);
  return p === null ? { value: null, source: "none", sample: 0 } : { value: p, source: "provisional", sample: trailingValues.length };
}

/** A provisional threshold is capped at `cap` (decision #116: the revenue per won minus the rep commission, so a "good" ad is never one that loses money); a target the admin set is never capped. */
export function capThreshold(th: Threshold, cap: number | null): Threshold {
  if (cap === null || !Number.isFinite(cap) || th.source !== "provisional" || th.value === null) return th;
  if (th.value <= cap) return { ...th, cap };
  return { ...th, value: cap, capped: true, uncapped: th.value, cap };
}

/** The lead type most of the counts belong to; null on a tie (no lead included). */
export function majorityType(c: { army: number; veteran: number }): "army" | "veteran" | null {
  if (c.army > c.veteran) return "army";
  if (c.veteran > c.army) return "veteran";
  return null;
}

// ---- cohorts ---------------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;

/** Leads created in a range ending at `endMs` (exclusive) are still maturing while the youngest of them is under `days` old at `nowMs`. */
export function cohortMaturing(endMs: number, nowMs: number, days = 45): boolean {
  return nowMs - endMs < days * DAY_MS;
}

/** Days since a creation instant at `nowMs` (whole days, never negative); null without a creation time. */
export function ageDays(createdMs: number | null, nowMs: number): number | null {
  if (createdMs === null || !Number.isFinite(createdMs)) return null;
  return Math.max(0, Math.floor((nowMs - createdMs) / DAY_MS));
}

// ---- small tests -----------------------------------------------------------------------------------------

/** Rows with their own spend under the threshold (default $20) are folded into one "small tests" row; rows with no spend of their own (the fallbacks) and rows at or above the threshold stay. */
export function collapseSmallTests<T extends { spend: number | null }>(rows: readonly T[], threshold = 20): { kept: T[]; small: T[] } {
  const kept: T[] = [];
  const small: T[] = [];
  for (const r of rows) (r.spend !== null && r.spend < threshold ? small : kept).push(r);
  return { kept, small };
}

// ---- fatigue ----------------------------------------------------------------------------------------------

export interface FatigueRule {
  frequencyAbove: number;
  ctrDropPct: number;
}

/** True when the window's frequency is above the limit and its CTR fell by more than the percentage against the prior window's CTR. */
export function fatigueOf(frequency: number | null, ctr: number | null, ctrPrior: number | null, rule: FatigueRule = { frequencyAbove: 3, ctrDropPct: 30 }): boolean {
  if (frequency === null || ctr === null || ctrPrior === null || !(ctrPrior > 0)) return false;
  return frequency > rule.frequencyAbove && ctr < ctrPrior * (1 - rule.ctrDropPct / 100);
}

/** Percentage change from prior to current; null when the prior is missing or zero. */
export function pctChange(current: number | null, prior: number | null): number | null {
  if (current === null || prior === null || !(prior !== 0)) return null;
  return ((current - prior) / Math.abs(prior)) * 100;
}

// ---- names ---------------------------------------------------------------------------------------------

/** Display names: ads that share a name get " (…1234)", the last four characters of their id, so two rows never read the same. When same-name ads also share their last four digits (Meta ids in one account often do), the suffix grows to the shortest tail that tells them apart. */
export function disambiguateNames(items: readonly { id: string; name: string | null }[]): Map<string, string> {
  const groups = new Map<string, string[]>();
  for (const it of items) {
    const k = (it.name ?? "").trim().toLowerCase();
    if (!k) continue;
    const g = groups.get(k) ?? [];
    g.push(it.id);
    groups.set(k, g);
  }
  const tailLen = new Map<string, number>();
  for (const [k, ids] of groups) {
    if (ids.length < 2) continue;
    let len = 4;
    const maxLen = Math.max(...ids.map((id) => id.length));
    while (len < maxLen && new Set(ids.map((id) => id.slice(-len))).size < new Set(ids).size) len += 1;
    tailLen.set(k, len);
  }
  const out = new Map<string, string>();
  for (const it of items) {
    const name = (it.name ?? "").trim();
    const len = tailLen.get(name.toLowerCase());
    out.set(it.id, !name ? it.id : len ? `${name} (…${it.id.slice(-len)})` : name);
  }
  return out;
}

/** Submissions per $1,000 of spend; null without spend. */
export function perThousand(count: number, spend: number): number | null {
  return spend > 0 ? (count / spend) * 1000 : null;
}
