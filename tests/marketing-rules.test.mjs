// The Marketing page's judgement rules (docs/DECISIONS.md #110), pure: the
// pipeline-first lead type (a contact with both tags and an Army opportunity
// is Army), the provisional threshold, the cohort maturing rule, the
// small-tests collapse, the fatigue rule, the name disambiguation, and that
// the row sums stay consistent. No server, no database: the modules are
// imported directly (Node strips the types). The three ad tables agreeing on
// the same ad is checked against the running server in tests/reconcile.test.mjs.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const rules = await import(pathToFileURL(path.join(ROOT, "src/lib/marketing/rules.ts")).href);
const rowsMod = await import(pathToFileURL(path.join(ROOT, "src/lib/marketing/tableRows.ts")).href);

const PIPES = { army: "ARMY_PIPE", veteran: "VET_PIPE" };
const TAGS = { army: ["army"], veteran: ["veteran"] };

describe("lead type: pipeline first, tags as the fallback", () => {
  test("a contact tagged both army and veteran with an Army opportunity is Army (from the pipeline)", () => {
    const r = rules.leadTypeFrom([{ pipelineId: PIPES.army, updatedAt: "2026-12-10T00:00:00Z" }], ["Army", "veteran", "vcn26"], TAGS, PIPES);
    assert.deepEqual(r, { type: "army", from: "pipeline", taggedBoth: true });
  });
  test("the most recently updated program opportunity decides when there are several", () => {
    const opps = [
      { pipelineId: PIPES.army, updatedAt: "2026-11-01T00:00:00Z" },
      { pipelineId: PIPES.veteran, updatedAt: "2026-12-01T00:00:00Z" },
    ];
    assert.equal(rules.leadTypeFrom(opps, ["army"], TAGS, PIPES).type, "veteran", "the Veteran opportunity is newer, so the army tag loses");
    assert.equal(rules.leadTypeFrom([...opps].reverse(), ["army"], TAGS, PIPES).type, "veteran", "order of the list does not matter");
  });
  test("an opportunity in another pipeline does not count; tags decide", () => {
    assert.deepEqual(rules.leadTypeFrom([{ pipelineId: "OTHER", updatedAt: "2026-12-10T00:00:00Z" }], ["veteran"], TAGS, PIPES), { type: "veteran", from: "tags", taggedBoth: false });
  });
  test("tags only: army, veteran, both = unknown, neither = unknown from none", () => {
    assert.equal(rules.leadTypeFrom([], ["army"], TAGS, PIPES).type, "army");
    assert.equal(rules.leadTypeFrom(null, ["VETERAN"], TAGS, PIPES).type, "veteran");
    assert.deepEqual(rules.leadTypeFrom([], ["army", "veteran"], TAGS, PIPES), { type: "unknown", from: "tags", taggedBoth: true });
    assert.deepEqual(rules.leadTypeFrom(undefined, [], TAGS, PIPES), { type: "unknown", from: "none", taggedBoth: false });
  });
  test("a null updated time sorts oldest", () => {
    const r = rules.leadTypeFrom([{ pipelineId: PIPES.army, updatedAt: null }, { pipelineId: PIPES.veteran, updatedAt: "2026-01-01T00:00:00Z" }], [], TAGS, PIPES);
    assert.equal(r.type, "veteran");
  });
});

describe("match rate, tracking gap and confidence", () => {
  test("match rate = GHL / Meta; null without Meta leads; the gap cutoff", () => {
    assert.equal(rules.matchRateOf(7, 10), 0.7);
    assert.equal(rules.matchRateOf(3, 0), null);
    assert.equal(rules.matchRateOf(3, null), null);
    assert.equal(rules.trackingGap(0.69, 0.7), true);
    assert.equal(rules.trackingGap(0.7, 0.7), false);
    assert.equal(rules.trackingGap(null, 0.7), false, "no Meta leads is not a gap");
  });
  test("confidence is low under 10 submissions or under 5 wons", () => {
    const rule = { minSubmissions: 10, minWon: 5 };
    assert.equal(rules.confidenceOf(9, 5, rule), "low");
    assert.equal(rules.confidenceOf(10, 4, rule), "low");
    assert.equal(rules.confidenceOf(10, 5, rule), "ok");
  });
});

describe("provisional threshold = trailing median x 1.5 until a target is set", () => {
  test("median of an odd and an even list, ignoring non-finite values", () => {
    assert.equal(rules.median([300, 100, 200]), 200);
    assert.equal(rules.median([100, 200, 300, 400]), 250);
    assert.equal(rules.median([NaN, 50, Infinity]), 50);
    assert.equal(rules.median([]), null);
  });
  test("the provisional threshold and the effective threshold", () => {
    assert.equal(rules.provisionalThreshold([100, 200, 300]), 300);
    assert.equal(rules.provisionalThreshold([100, 200, 300], 2), 400);
    assert.equal(rules.provisionalThreshold([]), null);
    assert.deepEqual(rules.effectiveThreshold(250, [100, 200, 300]), { value: 250, source: "target", sample: 0 });
    assert.deepEqual(rules.effectiveThreshold(null, [100, 200, 300], 1.5), { value: 300, source: "provisional", sample: 3 });
    assert.deepEqual(rules.effectiveThreshold(undefined, []), { value: null, source: "none", sample: 0 });
    assert.equal(rules.effectiveThreshold(0, [100]).source, "provisional", "a zero target is not a target");
  });
});

describe("cohorts, ages, small tests, fatigue, names", () => {
  const DAY = 86_400_000;
  test("a cohort is still maturing while its range ended under 45 days ago", () => {
    const now = Date.UTC(2026, 11, 17);
    assert.equal(rules.cohortMaturing(now - 44 * DAY, now, 45), true);
    assert.equal(rules.cohortMaturing(now - 45 * DAY, now, 45), false);
    assert.equal(rules.cohortMaturing(now + DAY, now, 45), true, "a range still in progress is maturing");
  });
  test("age in whole days, never negative, null without a time", () => {
    const now = Date.UTC(2026, 11, 17, 12);
    assert.equal(rules.ageDays(now - 10.9 * DAY, now), 10);
    assert.equal(rules.ageDays(now + DAY, now), 0);
    assert.equal(rules.ageDays(null, now), null);
  });
  test("rows under $20 of their own spend collapse; fallbacks (no spend) and rows at the threshold stay", () => {
    const rows = [{ k: "a", spend: 19.99 }, { k: "b", spend: 20 }, { k: "c", spend: null }, { k: "d", spend: 0 }, { k: "e", spend: 500 }];
    const { kept, small } = rules.collapseSmallTests(rows, 20);
    assert.deepEqual(kept.map((r) => r.k), ["b", "c", "e"]);
    assert.deepEqual(small.map((r) => r.k), ["a", "d"]);
  });
  test("the small-tests row sums the collapsed rows so nothing is lost", () => {
    const base = (over) => ({ ...rowsMod.emptyRow("ad:x", "ad", "x"), ...over });
    const small = [base({ spend: 5, metaLeads: 2, leads: 1, army: 1, submissions: 1, won: 0, revenue: 0 }), base({ spend: 10, metaLeads: 3, leads: 2, veteran: 2, submissions: 0, won: 1, wonVeteran: 1, revenue: 1500 })];
    const s = rowsMod.sumRows(small, "small", "Small tests");
    assert.equal(s.spend, 15);
    assert.equal(s.metaLeads, 5);
    assert.equal(s.leads, 3);
    assert.equal(s.army + s.veteran + s.unknown, s.leads);
    assert.equal(s.submissions, 1);
    assert.equal(s.won, 1);
    assert.equal(s.cps, 15);
    assert.equal(s.cpw, 15);
    assert.equal(s.revenue, 1500);
    assert.equal(s.roas, 100);
    assert.equal(s.matchRate, 3 / 5);
    assert.equal(s.confidence, "low");
  });
  test("fatigue = frequency above 3 and CTR down more than 30%", () => {
    const rule = { frequencyAbove: 3, ctrDropPct: 30 };
    assert.equal(rules.fatigueOf(3.5, 0.6, 1.0, rule), true);
    assert.equal(rules.fatigueOf(3.5, 0.71, 1.0, rule), false, "a 29% drop is not fatigue");
    assert.equal(rules.fatigueOf(3.0, 0.5, 1.0, rule), false, "frequency must be above the limit");
    assert.equal(rules.fatigueOf(4, 0.5, null, rule), false, "no prior CTR, no verdict");
    assert.equal(rules.fatigueOf(4, 0.5, 0, rule), false);
  });
  test("ads sharing a name get the last 4 of their id; unique names stay; a blank name is the id", () => {
    const m = rules.disambiguateNames([
      { id: "1234567890", name: "New Leads Ad" },
      { id: "9876543210", name: "new leads ad" },
      { id: "5555555555", name: "Meme V1" },
      { id: "4444444444", name: null },
    ]);
    assert.equal(m.get("1234567890"), "New Leads Ad (…7890)");
    assert.equal(m.get("9876543210"), "new leads ad (…3210)");
    assert.equal(m.get("5555555555"), "Meme V1");
    assert.equal(m.get("4444444444"), "4444444444");
  });
  test("same-name ads whose ids share the last 4 digits get a longer tail, the shortest that tells them apart", () => {
    const m = rules.disambiguateNames([
      { id: "120210000000310311", name: "New Leads Ad" },
      { id: "120210000000320311", name: "New Leads Ad" },
      { id: "120210000000330311", name: "New Leads Ad" },
      { id: "120210000000340553", name: "New Leads Ad" },
    ]);
    assert.equal(m.get("120210000000310311"), "New Leads Ad (…10311)");
    assert.equal(m.get("120210000000320311"), "New Leads Ad (…20311)");
    assert.equal(m.get("120210000000340553"), "New Leads Ad (…40553)");
    assert.equal(new Set([...m.values()]).size, 4, "every display name is distinct");
  });
  test("submissions per $1,000 and percentage change", () => {
    assert.equal(rules.perThousand(3, 1500), 2);
    assert.equal(rules.perThousand(3, 0), null);
    assert.equal(rules.pctChange(70, 100), -30);
    assert.equal(rules.pctChange(70, 0), null);
  });
});

describe("thresholds per lead type, capped; trailing confidence (decision #116)", () => {
  const biz = JSON.parse(fs.readFileSync(path.join(ROOT, "config/marketing-business.json"), "utf8"));
  const caps = { veteran: biz.enrollmentValue.veteran - biz.economics.repCommissionPerWon, army: biz.enrollmentValue.army - biz.economics.repCommissionPerWon };
  test("the caps are the revenue per won minus the rep commission: $1,250 Veteran, $910 Army", () => {
    assert.equal(caps.veteran, 1250);
    assert.equal(caps.army, 910);
  });
  test("a provisional cost per won above the cap is brought down to it and marked; one under it keeps its value", () => {
    const prov = rules.effectiveThreshold(null, [1000, 1400, 2000], 1.5); // median 1400 × 1.5 = 2100
    const capped = rules.capThreshold(prov, caps.veteran);
    assert.equal(capped.value, 1250);
    assert.equal(capped.capped, true);
    assert.equal(capped.uncapped, 2100);
    assert.equal(capped.source, "provisional");
    assert.equal(capped.sample, 3);
    const under = rules.capThreshold(rules.effectiveThreshold(null, [400, 500, 600], 1.5), caps.army); // 750
    assert.equal(under.value, 750);
    assert.ok(!under.capped);
    assert.equal(under.cap, 910);
  });
  test("a target the admin set is never capped; no threshold stays none", () => {
    const t = rules.capThreshold(rules.effectiveThreshold(3000, [100], 1.5), caps.veteran);
    assert.equal(t.value, 3000);
    assert.equal(t.source, "target");
    assert.ok(!t.capped);
    assert.equal(rules.capThreshold({ value: null, source: "none", sample: 0 }, caps.veteran).value, null);
    assert.equal(rules.capThreshold(rules.effectiveThreshold(null, [5000], 1.5), null).value, 7500, "no cap given = unchanged");
  });
  test("confidence is judged on the trailing window's submissions and wons: 10+ and 5+", () => {
    assert.equal(rules.confidenceOf(9, 5), "low");
    assert.equal(rules.confidenceOf(10, 4), "low");
    assert.equal(rules.confidenceOf(10, 5), "ok");
    assert.equal(rules.confidenceOf(30, 6, { minSubmissions: 10, minWon: 5 }), "ok");
    // The rows carry the trailing figures; the sum helper judges the total on them when present.
    const r = { ...rowsMod.emptyRow("ad:1", "ad", "A"), spend: 100, submissions: 1, won: 0, trailingSpend: 900, trailingSubmissions: 12, trailingWon: 6, trailingWonArmy: 2, trailingWonVeteran: 4 };
    const t = rowsMod.sumRows([r, { ...r, key: "ad:2" }], "t", "T");
    assert.equal(t.trailingSubmissions, 24);
    assert.equal(t.trailingWon, 12);
    assert.equal(t.confidence, "ok");
    assert.equal(t.cpwTrailing, 1800 / 12);
    const noTrail = rowsMod.sumRows([{ ...rowsMod.emptyRow("ad:3", "ad", "C"), submissions: 11, won: 6 }], "t", "T");
    assert.equal(noTrail.confidence, "ok", "without trailing figures the range decides");
    assert.equal(noTrail.trailingSpend, null);
  });
  test("majority type: the type most leads belong to; a tie or no lead is null", () => {
    assert.equal(rules.majorityType({ army: 3, veteran: 1 }), "army");
    assert.equal(rules.majorityType({ army: 1, veteran: 3 }), "veteran");
    assert.equal(rules.majorityType({ army: 2, veteran: 2 }), null);
    assert.equal(rules.majorityType({ army: 0, veteran: 0 }), null);
  });
});
