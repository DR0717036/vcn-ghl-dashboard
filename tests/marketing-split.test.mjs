// The Army vs Veteran split by lead outcome share, the NGT funder windows,
// and the roll-up rule that account cards sum to the All accounts card
// (owner request 2026-12-16; docs/DECISIONS.md #108). Pure module, loaded
// straight from src with Node's own TypeScript stripping; no server.
//   npm test

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { accountSplitByAd, addSplit, isGapAd, emptyOutcome, emptySplit, inFunderWindow, leadTypeOf, metricsOf, monthWindow, monthWindows, splitAd, splitDiffs, splitSpend, sumSplits, taggedBoth } from "../src/lib/marketing/split.ts";

const RULE = { army: ["army"], veteran: ["veteran"] };
const VALUE = { army: 1160, veteran: 1500 };
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} vs ${b}`);

describe("lead type from tags", () => {
  test("army, veteran, unknown; case and spaces ignored", () => {
    assert.equal(leadTypeOf(["Army", "vcn26"], RULE), "army");
    assert.equal(leadTypeOf([" veteran "], RULE), "veteran");
    assert.equal(leadTypeOf(["vcn26"], RULE), "unknown");
    assert.equal(leadTypeOf([], RULE), "unknown");
    assert.equal(leadTypeOf(null, RULE), "unknown");
  });
  test("both tags = unknown (ambiguous), and reported", () => {
    assert.equal(leadTypeOf(["army", "veteran"], RULE), "unknown");
    assert.equal(taggedBoth(["army", "veteran"], RULE), true);
    assert.equal(taggedBoth(["army"], RULE), false);
  });
});

describe("spend split by lead share", () => {
  test("proportional, and the three parts add up to the spend exactly", () => {
    const s = splitSpend(1000, { army: 3, veteran: 6, unknown: 1 });
    near(s.army, 300, "army");
    near(s.veteran, 600, "veteran");
    near(s.unattributed, 100, "unattributed");
    assert.equal(s.army + s.veteran + s.unattributed, 1000);
  });
  test("unknown leads take their share (unattributed)", () => {
    const s = splitSpend(90, { army: 0, veteran: 2, unknown: 1 });
    near(s.veteran, 60, "veteran");
    near(s.unattributed, 30, "unattributed");
    assert.equal(s.army, 0);
  });
  test("an ad with spend and no leads is wholly unattributed", () => {
    const s = splitSpend(250, { army: 0, veteran: 0, unknown: 0 });
    assert.deepEqual(s, { army: 0, veteran: 0, unattributed: 250 });
  });
  test("no spend, no split", () => {
    assert.deepEqual(splitSpend(0, { army: 5, veteran: 5, unknown: 0 }), { army: 0, veteran: 0, unattributed: 0 });
  });
  test("awkward thirds still add up", () => {
    const s = splitSpend(100, { army: 1, veteran: 1, unknown: 1 });
    assert.equal(s.army + s.veteran + s.unattributed, 100);
  });
});

describe("one ad's split", () => {
  const ad = { spend: 1000, leads: { army: 2, veteran: 6, unknown: 2 }, submissions: { army: 1, veteran: 3, unknown: 0 }, won: { army: 1, veteran: 2, unknown: 1 }, lost: { army: 0, veteran: 1, unknown: 1 } };
  const s = splitAd(ad, VALUE);
  test("per side: spend share, counts, revenue = won x value", () => {
    near(s.army.spend, 200, "army spend");
    near(s.veteran.spend, 600, "veteran spend");
    near(s.unattributed.spend, 200, "unattributed spend");
    assert.equal(s.army.revenue, 1160);
    assert.equal(s.veteran.revenue, 3000);
    assert.equal(s.unattributed.revenue, 0, "an unknown-type won earns nothing here");
    assert.equal(s.total.revenue, 4160);
    assert.equal(s.total.won, 4);
    assert.equal(s.total.lost, 2);
    assert.equal(s.total.leads, 10);
  });
  test("metrics: cost per lead / submission / won and ROAS", () => {
    const m = metricsOf(s.veteran);
    near(m.cpl, 100, "cpl");
    near(m.cps, 200, "cps");
    near(m.cpw, 300, "cpw");
    near(m.roas, 5, "roas");
    const t = metricsOf(s.total);
    near(t.roas, 4.16, "total roas");
    const none = metricsOf({ spend: 0, leads: 3, submissions: 1, won: 0, lost: 0, revenue: 0 });
    assert.deepEqual(none, { cpl: null, cps: null, cpw: null, roas: null });
    const noWon = metricsOf({ spend: 100, leads: 3, submissions: 1, won: 0, lost: 0, revenue: 0 });
    assert.equal(noWon.cpw, null);
    assert.equal(noWon.roas, 0);
  });
  test("a zero-lead ad with spend is counted and wholly unattributed", () => {
    const z = splitAd({ ...emptyOutcome(), spend: 80 }, VALUE);
    assert.equal(z.zeroLeadAds, 1);
    assert.equal(z.unattributed.spend, 80);
    assert.equal(z.total.spend, 80);
    assert.equal(s.zeroLeadAds, 0);
  });
});

describe("roll-ups: account cards sum to the All accounts card", () => {
  const rnd = (seed) => () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const r = rnd(7);
  const ads = Array.from({ length: 40 }, (_, i) => ({
    account: `acc${i % 3}`,
    out: { spend: Math.round(r() * 500 * 100) / 100, leads: { army: Math.floor(r() * 4), veteran: Math.floor(r() * 6), unknown: Math.floor(r() * 2) }, submissions: { army: Math.floor(r() * 2), veteran: Math.floor(r() * 3), unknown: 0 }, won: { army: Math.floor(r() * 2), veteran: Math.floor(r() * 2), unknown: Math.floor(r() * 2) }, lost: { army: Math.floor(r() * 2), veteran: Math.floor(r() * 2), unknown: 0 } },
  }));
  const accounts = new Map();
  for (const a of ads) {
    const acc = accounts.get(a.account) ?? emptySplit();
    addSplit(acc, splitAd(a.out, VALUE));
    accounts.set(a.account, acc);
  }
  const all = sumSplits(accounts.values());
  const direct = sumSplits(ads.map((a) => splitAd(a.out, VALUE)));
  test("the three account cards add up to the All accounts card in every part", () => {
    assert.deepEqual(splitDiffs(all, direct, "all"), []);
    assert.equal(all.ads, 40);
    const spend = ads.reduce((s, a) => s + a.out.spend, 0);
    near(all.total.spend, spend, "total spend");
    near(all.army.spend + all.veteran.spend + all.unattributed.spend, spend, "sides add up");
    assert.equal(all.total.won, ads.reduce((s, a) => s + a.out.won.army + a.out.won.veteran + a.out.won.unknown, 0));
  });
  test("splitDiffs reports a part that does not add up", () => {
    const broken = sumSplits(accounts.values());
    broken.veteran.spend += 5;
    const d = splitDiffs(all, broken, "x");
    assert.equal(d.length, 1);
    assert.match(d[0], /veteran spend/);
  });
});

describe("NGT funder windows (since 2026-07-20)", () => {
  test("day boundary: the funder's first day counts, the day before does not", () => {
    assert.equal(inFunderWindow("2026-07-19", "2026-07-20"), false);
    assert.equal(inFunderWindow("2026-07-20", "2026-07-20"), true);
    assert.equal(inFunderWindow("2026-12-16", "2026-07-20"), true);
  });
  test("month windows: first starts on the funder's day, last ends today, whole months between", () => {
    const w = monthWindows("2026-07-20", "2026-12-16");
    assert.deepEqual(
      w.map((x) => [x.key, x.since, x.until, x.partial]),
      [
        ["2026-07", "2026-07-20", "2026-07-31", true],
        ["2026-08", "2026-08-01", "2026-08-31", false],
        ["2026-09", "2026-09-01", "2026-09-30", false],
        ["2026-10", "2026-10-01", "2026-10-31", false],
        ["2026-11", "2026-11-01", "2026-11-30", false],
        ["2026-12", "2026-12-01", "2026-12-16", true],
      ],
    );
    assert.equal(w[0].label, "Jul 2026");
  });
  test("edge cases: same day, year rollover, before the funder", () => {
    assert.deepEqual(monthWindows("2026-07-20", "2026-07-20").map((x) => [x.since, x.until]), [["2026-07-20", "2026-07-20"]]);
    const y = monthWindows("2026-11-15", "2027-02-03");
    assert.deepEqual(y.map((x) => x.key), ["2026-11", "2026-12", "2027-01", "2027-02"]);
    assert.equal(y[2].until, "2027-01-31");
    assert.deepEqual(monthWindows("2026-07-20", "2026-07-19"), []);
    assert.equal(monthWindow("2026-06", "2026-07-20", "2026-12-16"), null, "a month before the funder has no window");
    assert.equal(monthWindow("2027-01", "2026-07-20", "2026-12-16"), null, "a future month has no window");
    assert.deepEqual(monthWindow("2026-07", "2026-07-20", "2026-12-16")?.since, "2026-07-20");
  });
});

describe("spend by ad, not by lead count (decision #116)", () => {
  const out = (spend, leads, won = { army: 0, veteran: 0, unknown: 0 }) => ({ ...emptyOutcome(), spend, leads: { ...leads }, won: { ...won } });
  const GAP = 0.7;
  const addsUp = (s) => near(s.army.spend + s.veteran.spend + s.unattributed.spend, s.total.spend, "army + veteran + unattributed = total spend");

  test("id ads: each ad's spend goes to its own leads' types; the unknown share is unattributed", () => {
    const ads = [
      { out: out(300, { army: 2, veteran: 1, unknown: 0 }), metaLeads: 3 },
      { out: out(100, { army: 0, veteran: 1, unknown: 1 }), metaLeads: 2 },
    ];
    const s = accountSplitByAd(ads, [], VALUE, GAP);
    near(s.army.spend, 200, "army");
    near(s.veteran.spend, 150, "veteran");
    near(s.unattributed.spend, 50, "unknown share");
    assert.equal(s.noLeadSpend, 0);
    assert.equal(s.gapSpend, 0);
    assert.equal(s.fallbackSpend, 0);
    assert.equal(s.ads, 2);
    addsUp(s);
  });

  test("tracking-gap ads: their spend is assigned to the account's no-id leads by those leads' type shares; id ads keep their own split", () => {
    const gap = { out: out(500, { army: 1, veteran: 1, unknown: 0 }), metaLeads: 20 }; // 2 of 20 = 10% match
    const idAd = { out: out(300, { army: 2, veteran: 1, unknown: 0 }), metaLeads: 3 };
    const placed = out(0, { army: 6, veteran: 4, unknown: 0 }, { army: 1, veteran: 1, unknown: 0 });
    const s = accountSplitByAd([gap, idAd], [placed], VALUE, GAP);
    near(s.army.spend, 200 + 300, "army: 2/3 of the id ad + 6/10 of the gap pool");
    near(s.veteran.spend, 100 + 200, "veteran: 1/3 of the id ad + 4/10 of the gap pool");
    near(s.unattributed.spend, 0, "nothing unattributed");
    near(s.gapSpend, 500, "the gap pool");
    assert.equal(s.gapAds, 1);
    assert.equal(s.fallbackSpend, 0);
    // Counts are unchanged by the rule: every lead on the account counted once by type.
    assert.equal(s.army.leads, 1 + 2 + 6);
    assert.equal(s.veteran.leads, 1 + 1 + 4);
    assert.equal(s.veteran.won, 1);
    assert.equal(s.veteran.revenue, 1500);
    addsUp(s);
  });

  test("an ad with spend and no Meta lead (and no GHL lead) stays unattributed", () => {
    const s = accountSplitByAd([{ out: out(80, { army: 0, veteran: 0, unknown: 0 }), metaLeads: 0 }, { out: out(20, { army: 0, veteran: 0, unknown: 0 }), metaLeads: null }], [out(0, { army: 3, veteran: 0, unknown: 0 })], VALUE, GAP);
    near(s.noLeadSpend, 100, "no-lead spend");
    assert.equal(s.zeroLeadAds, 2);
    near(s.unattributed.spend, 100, "unattributed");
    near(s.army.spend, 0, "the placed leads get nothing from ads Meta reports no lead for");
    assert.equal(s.gapSpend, 0);
    addsUp(s);
  });

  test("the fallback: no-id leads but no tracking-gap ad = lead-count share over every lead", () => {
    const s = accountSplitByAd([{ out: out(300, { army: 2, veteran: 1, unknown: 0 }), metaLeads: 3 }], [out(0, { army: 0, veteran: 3, unknown: 0 })], VALUE, GAP);
    near(s.army.spend, 100, "2 of 6 leads");
    near(s.veteran.spend, 200, "4 of 6 leads");
    near(s.fallbackSpend, 300, "all of it by the fallback");
    assert.equal(s.gapSpend, 0);
    addsUp(s);
  });

  test("tracking-gap ads with no no-id leads: a gap ad's spend goes by its own few leads, or is unattributed when it has none", () => {
    const s = accountSplitByAd([{ out: out(500, { army: 1, veteran: 0, unknown: 0 }), metaLeads: 20 }, { out: out(200, { army: 0, veteran: 0, unknown: 0 }), metaLeads: 15 }], [], VALUE, GAP);
    near(s.army.spend, 500, "own lead");
    near(s.noLeadSpend, 200, "no GHL lead at all");
    near(s.unattributed.spend, 200, "unattributed");
    assert.equal(s.gapSpend, 0);
    assert.equal(s.gapAds, 0);
    addsUp(s);
  });

  test("isGapAd: Meta leads needed; under the cutoff share, zero GHL leads included", () => {
    assert.equal(isGapAd({ out: out(10, { army: 0, veteran: 0, unknown: 0 }), metaLeads: null }, GAP), false);
    assert.equal(isGapAd({ out: out(10, { army: 0, veteran: 0, unknown: 0 }), metaLeads: 0 }, GAP), false);
    assert.equal(isGapAd({ out: out(10, { army: 0, veteran: 0, unknown: 0 }), metaLeads: 5 }, GAP), true);
    assert.equal(isGapAd({ out: out(10, { army: 6, veteran: 0, unknown: 0 }), metaLeads: 10 }, GAP), true);
    assert.equal(isGapAd({ out: out(10, { army: 7, veteran: 0, unknown: 0 }), metaLeads: 10 }, GAP), false);
  });

  test("roll-ups carry the gap and fallback spend, and splitDiffs reports a difference in them", () => {
    const a = accountSplitByAd([{ out: out(500, { army: 0, veteran: 0, unknown: 0 }), metaLeads: 20 }], [out(0, { army: 1, veteran: 1, unknown: 0 })], VALUE, GAP);
    const b = accountSplitByAd([{ out: out(300, { army: 2, veteran: 1, unknown: 0 }), metaLeads: 3 }], [out(0, { army: 0, veteran: 3, unknown: 0 })], VALUE, GAP);
    const all = sumSplits([a, b]);
    near(all.gapSpend, 500, "gap spend summed");
    near(all.fallbackSpend, 300, "fallback spend summed");
    assert.equal(all.gapAds, 1);
    const broken = sumSplits([a, b]);
    broken.gapSpend += 1;
    assert.match(splitDiffs(all, broken, "x").join("\n"), /tracking-gap spend/);
  });
});
