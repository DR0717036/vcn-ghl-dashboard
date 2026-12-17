// Account placement for leads without a usable Meta ad id (docs/DECISIONS.md
// #111), pure: each rule in order (page name in the source, the source /
// form name, the tag), the configurable default for vcn26, the Unplaced
// fallback, and the account-level split that shares an account's spend over
// every lead it has. No server, no database.

import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const pl = await import(pathToFileURL(path.join(ROOT, "src/lib/marketing/placement.ts")).href);
const split = await import(pathToFileURL(path.join(ROOT, "src/lib/marketing/split.ts")).href);

const CFG = {
  pages: { "cyber careers network": "1998", "veteran careers network": "8083", "mission cyber": "8185" },
  sources: { missioncyber: "8185", "mission cyber": "8185", vcn26: "1998", vcn: "1998" },
  tags: { missioncyber: "8185", missoncyber: "8185", vcn26: "1998", "vcn26 referral": "1998" },
};
const ACCOUNTS = ["act_1001998", "act_2008083", "act_3008185"];

describe("placement rules, in order", () => {
  test("page: the Facebook page named in the source wins, whatever the tags say", () => {
    assert.deepEqual(pl.placeContact({ source: "Facebook form lead (Mission Cyber)", tags: ["vcn26"] }, CFG), { rule: "page", suffix: "8185", matched: "mission cyber" });
    assert.deepEqual(pl.placeContact({ source: "Veteran Careers Network", tags: [] }, CFG), { rule: "page", suffix: "8083", matched: "veteran careers network" });
    assert.equal(pl.placeContact({ source: "  facebook form lead ( Cyber Careers Network ) ", tags: [] }, CFG).suffix, "1998", "case and spacing do not matter");
  });
  test("source: the Zapier source / form name places the lead when no page is named", () => {
    assert.deepEqual(pl.placeContact({ source: "missioncyber", tags: ["army", "vcn26"] }, CFG), { rule: "source", suffix: "8185", matched: "missioncyber" });
    assert.equal(pl.placeContact({ source: "VCN26", tags: [] }, CFG).rule, "source");
  });
  test("tag: the first configured tag the contact carries, when the source says nothing", () => {
    assert.deepEqual(pl.placeContact({ source: null, tags: ["Army", "VCN26", "fy27"] }, CFG), { rule: "tag", suffix: "1998", matched: "vcn26" });
    assert.deepEqual(pl.placeContact({ source: "", tags: ["veteran", "missoncyber"] }, CFG), { rule: "tag", suffix: "8185", matched: "missoncyber" });
    assert.equal(pl.placeContact({ source: "Facebook", tags: ["vcn26", "missioncyber"] }, CFG).suffix, "8185", "config order decides when a contact carries two placing tags");
  });
  test("the vcn26 default is the config, not the code: move it to the VCN-page account by changing the suffix", () => {
    const moved = { ...CFG, tags: { ...CFG.tags, vcn26: "8083" } };
    assert.equal(pl.placeContact({ source: null, tags: ["vcn26"] }, CFG).suffix, "1998");
    assert.equal(pl.placeContact({ source: null, tags: ["vcn26"] }, moved).suffix, "8083");
  });
  test("none: nothing matched is Unplaced, never guessed (ccusa26 has no connected account)", () => {
    assert.deepEqual(pl.placeContact({ source: "CCUSA26", tags: ["ccusa26", "army"] }, CFG), { rule: "none", suffix: null, matched: null });
    assert.deepEqual(pl.placeContact({ source: null, tags: null }, CFG), { rule: "none", suffix: null, matched: null });
    assert.equal(pl.placeContact({ source: "Facebook Ad", tags: ["army", "tier 6"] }, CFG).rule, "none");
  });
  test("a suffix resolves to the connected account that ends with it; an unknown suffix resolves to nothing", () => {
    assert.equal(pl.accountIdForSuffix("8185", ACCOUNTS), "act_3008185");
    assert.equal(pl.accountIdForSuffix("1998", ACCOUNTS), "act_1001998");
    assert.equal(pl.accountIdForSuffix("0000", ACCOUNTS), null);
    assert.equal(pl.accountIdForSuffix(null, ACCOUNTS), null);
  });
  test("empty config places nothing", () => {
    assert.equal(pl.placeContact({ source: "missioncyber", tags: ["vcn26"] }, { pages: {}, sources: {}, tags: {} }).rule, "none");
  });
});

describe("account-level split: every lead on the account shares its spend", () => {
  const VALUE = { army: 1160, veteran: 1500 };
  const ad = (spend, leads, won = { army: 0, veteran: 0, unknown: 0 }) => ({ ...split.emptyOutcome(), spend, leads, won });
  test("placed leads change the type shares; the no-lead ads' spend stays unattributed; parts add up", () => {
    const ads = [ad(600, { army: 1, veteran: 1, unknown: 0 }), ad(400, { army: 0, veteran: 0, unknown: 0 })];
    const placed = { ...split.emptyOutcome(), leads: { army: 8, veteran: 0, unknown: 0 }, won: { army: 2, veteran: 0, unknown: 0 } };
    const s = split.accountSplit(ads, [placed], VALUE);
    assert.equal(s.total.spend, 1000);
    assert.equal(s.noLeadSpend, 400);
    assert.equal(s.zeroLeadAds, 1);
    assert.equal(s.ads, 2);
    assert.equal(s.total.leads, 10, "ad leads plus placed leads");
    assert.equal(s.army.leads, 9);
    assert.equal(s.army.spend, 540, "600 attributable × 9/10");
    assert.equal(s.veteran.spend, 60, "600 × 1/10");
    assert.equal(s.unattributed.spend, 400, "only the no-lead ad");
    assert.equal(s.army.spend + s.veteran.spend + s.unattributed.spend, s.total.spend);
    assert.equal(s.army.won, 2);
    assert.equal(s.total.revenue, 2 * 1160);
    assert.equal(split.unknownTypeSpend(s), 0);
  });
  test("unknown-type leads take their share, which is unattributed beyond the no-lead spend", () => {
    const s = split.accountSplit([ad(300, { army: 1, veteran: 1, unknown: 1 })], [], VALUE);
    assert.equal(s.army.spend, 100);
    assert.equal(s.veteran.spend, 100);
    assert.equal(s.unattributed.spend, 100);
    assert.equal(s.noLeadSpend, 0);
    assert.equal(split.unknownTypeSpend(s), 100);
  });
  test("placed leads never bring spend of their own; an account with no ads has counts and zero spend", () => {
    const placed = { ...split.emptyOutcome(), spend: 999, leads: { army: 3, veteran: 2, unknown: 0 }, submissions: { army: 1, veteran: 0, unknown: 0 } };
    const s = split.accountSplit([], [placed], VALUE);
    assert.equal(s.total.spend, 0);
    assert.equal(s.total.leads, 5);
    assert.equal(s.total.submissions, 1);
    assert.equal(split.metricsOf(s.total).cpl, null, "no spend, no cost");
  });
  test("no leads at all: every dollar is unattributed", () => {
    const s = split.accountSplit([ad(250, { army: 0, veteran: 0, unknown: 0 })], [], VALUE);
    assert.equal(s.unattributed.spend, 250);
    assert.equal(s.noLeadSpend, 250);
  });
  test("the sum of account splits keeps the parts adding up (the All accounts card)", () => {
    const a = split.accountSplit([ad(600, { army: 1, veteran: 1, unknown: 0 })], [{ ...split.emptyOutcome(), leads: { army: 8, veteran: 0, unknown: 0 } }], VALUE);
    const b = split.accountSplit([ad(300, { army: 0, veteran: 3, unknown: 0 })], [], VALUE);
    const all = split.sumSplits([a, b]);
    assert.equal(all.total.spend, 900);
    assert.equal(all.total.leads, 13);
    assert.ok(Math.abs(all.army.spend + all.veteran.spend + all.unattributed.spend - all.total.spend) < 1e-9);
    assert.equal(all.ads, 2);
  });
});

describe("account-level split: rounding residue", () => {
  test("with no unknown-type lead the unattributed spend is exactly zero, never a negative zero (printed as -0.00)", () => {
    const ad = (spend, leads) => ({ ...split.emptyOutcome(), spend, leads });
    for (const spend of [100, 9441.6, 0.3, 1234.57]) {
      const s = split.accountSplit([ad(spend, { army: 1, veteran: 2, unknown: 0 })], [], { army: 1160, veteran: 1500 });
      assert.ok(s.unattributed.spend >= 0 && !Object.is(s.unattributed.spend, -0), `spend ${spend}: unattributed ${s.unattributed.spend}`);
      assert.equal(s.unattributed.spend.toFixed(2), "0.00");
      assert.ok(Math.abs(s.army.spend + s.veteran.spend + s.unattributed.spend - spend) < 1e-6, "parts still add up to the spend");
    }
  });
});
