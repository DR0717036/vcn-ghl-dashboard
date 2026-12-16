// Per-ad attribution (owner request 2026-12-16; docs/DECISIONS.md #107):
// the custom-field id lookup, the ad → ad set → campaign → tag join, and
// the duplicate-contact check. These are pure modules (no database, no
// server), loaded straight from src with Node's own TypeScript stripping.
//   npm test   (runs with the other suites; needs no server for this file)

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { adIdsOf, cleanMetaId, pickAdFieldIds } from "../src/lib/sync/adFields.ts";
import { joinContact, pageFromSource, rowKeyFor } from "../src/lib/marketing/adjoin.ts";
import { findDuplicates, normEmail, normPhone } from "../src/lib/marketing/duplicates.ts";

describe("custom field id lookup (GET /locations/{id}/customFields, by name)", () => {
  const fields = [
    { id: "f_other", name: "What starting monthly advertising budget is approved?", model: "contact" },
    { id: "f_ad", name: "AD ID", model: "contact" },
    { id: "f_campaign", name: "campaign id", model: "contact" },
    { id: "f_adset_opp", name: "Adset ID", model: "opportunity" },
    { id: "f_adset", name: "  adset  ID ", model: "contact" },
  ];
  test("finds the three fields by name, case-insensitive, contact model only, first match wins", () => {
    const ids = pickAdFieldIds(fields);
    assert.equal(ids.adId, "f_ad");
    assert.equal(ids.adsetId, "f_adset");
    assert.equal(ids.campaignId, "f_campaign");
    assert.deepEqual(ids.missing, []);
  });
  test("reports what is missing instead of guessing", () => {
    const ids = pickAdFieldIds(fields.filter((f) => f.id !== "f_ad"));
    assert.equal(ids.adId, null);
    assert.deepEqual(ids.missing, ["AD ID"]);
  });
  test("reads the values off a contact's customFields list by field id", () => {
    const ids = pickAdFieldIds(fields);
    const got = adIdsOf(
      [
        { id: "f_other", value: "3+ years" },
        { id: "f_ad", value: "120210000000311" },
        { id: "f_adset", value: " 120210000000222 " },
        { id: "f_campaign", value: 120210000000111 },
      ],
      ids,
    );
    assert.deepEqual(got, { adId: "120210000000311", adsetId: "120210000000222", campaignId: "120210000000111" });
  });
  test("empty, missing or non-id values are null", () => {
    const ids = pickAdFieldIds(fields);
    assert.deepEqual(adIdsOf([{ id: "f_ad", value: "" }, { id: "f_adset", value: null }], ids), { adId: null, adsetId: null, campaignId: null });
    assert.deepEqual(adIdsOf(undefined, ids), { adId: null, adsetId: null, campaignId: null });
    assert.equal(cleanMetaId("n/a"), null);
    assert.equal(cleanMetaId("ad.120210000000311"), "120210000000311");
    assert.equal(cleanMetaId(["120210000000311"]), "120210000000311");
    assert.equal(cleanMetaId({ nested: true }), null);
  });
});

describe("three-level join: ad id, then ad set id, then campaign id, then the tag/source campaign", () => {
  const index = {
    ads: new Map([["ad1", { adsetId: "as1", campaignId: "c1", accountId: "act_1" }]]),
    adsets: new Map([["as1", { campaignId: "c1", accountId: "act_1" }], ["as2", { campaignId: "c2", accountId: "act_2" }]]),
    campaigns: new Map([["c1", { accountId: "act_1" }], ["c2", { accountId: "act_2" }]]),
  };
  test("ad id wins and fills the ad set and campaign from the cache", () => {
    const a = joinContact({ adId: "ad1", adsetId: null, campaignId: "wrong", groupKey: "vcn" }, index);
    assert.equal(a.level, "ad");
    assert.equal(a.known, true);
    assert.deepEqual([a.adId, a.adsetId, a.campaignId, a.accountId], ["ad1", "as1", "c1", "act_1"]);
    assert.equal(rowKeyFor(a, "ad"), "ad:ad1");
    assert.equal(rowKeyFor(a, "adset"), "adset:as1");
    assert.equal(rowKeyFor(a, "campaign"), "campaign:c1");
  });
  test("an ad id the Meta cache does not know still wins (known: false), and keeps the contact's other ids", () => {
    const a = joinContact({ adId: "ad9", adsetId: "as2", campaignId: null, groupKey: "vcn" }, index);
    assert.equal(a.level, "ad");
    assert.equal(a.known, false);
    assert.deepEqual([a.adId, a.adsetId, a.campaignId], ["ad9", "as2", "c2"]);
  });
  test("ad set id when there is no ad id", () => {
    const a = joinContact({ adId: null, adsetId: "as2", campaignId: null, groupKey: "missioncyber" }, index);
    assert.equal(a.level, "adset");
    assert.deepEqual([a.adsetId, a.campaignId, a.accountId], ["as2", "c2", "act_2"]);
    assert.equal(rowKeyFor(a, "ad"), "adset:as2");
    assert.equal(rowKeyFor(a, "adset"), "adset:as2");
    assert.equal(rowKeyFor(a, "campaign"), "campaign:c2");
  });
  test("campaign id when there is neither", () => {
    const a = joinContact({ adId: "", adsetId: null, campaignId: "c1", groupKey: "vcn" }, index);
    assert.equal(a.level, "campaign");
    assert.equal(a.accountId, "act_1");
    assert.equal(rowKeyFor(a, "ad"), "campaign:c1");
    assert.equal(rowKeyFor(a, "campaign"), "campaign:c1");
  });
  test("no ids at all: the tag/source campaign is the last fallback, in every view", () => {
    const a = joinContact({ adId: null, adsetId: null, campaignId: null, groupKey: "ccusa" }, index);
    assert.equal(a.level, "group");
    assert.equal(rowKeyFor(a, "ad"), "group:ccusa");
    assert.equal(rowKeyFor(a, "adset"), "group:ccusa");
    assert.equal(rowKeyFor(a, "campaign"), "group:ccusa");
  });
  test("the Facebook page comes off the GHL source when it is there", () => {
    assert.equal(pageFromSource("Facebook form lead (Veteran Careers Network)"), "Veteran Careers Network");
    assert.equal(pageFromSource("facebook form lead ( Mission Cyber )"), "Mission Cyber");
    assert.equal(pageFromSource("Missioncyber"), null);
    assert.equal(pageFromSource(null), null);
  });
});

describe("possible duplicates: same email or phone, created within 10 minutes, last 7 days", () => {
  const now = new Date("2026-12-16T20:00:00Z");
  const at = (minutesAgo) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();
  const contacts = [
    { id: "a", name: "Ann", email: "Ann@Example.com", phone: "+1 (555) 123-4567", dateAdded: at(30), source: "Facebook form lead (Mission Cyber)" },
    { id: "b", name: "Ann Lee", email: "ann@example.com", phone: null, dateAdded: at(27), source: "Zapier" },
    { id: "c", name: "Ann again", email: null, phone: "5551234567", dateAdded: at(5), source: "Zapier" },
    { id: "d", name: "Bob", email: "bob@example.com", phone: "5559990000", dateAdded: at(60), source: "Missioncyber" },
    { id: "e", name: "Bob", email: "bob@example.com", phone: "15559990000", dateAdded: at(52), source: "Facebook" },
    { id: "old1", name: "Old", email: "old@example.com", phone: null, dateAdded: "2026-11-01T10:00:00Z", source: "x" },
    { id: "old2", name: "Old", email: "old@example.com", phone: null, dateAdded: "2026-11-01T10:03:00Z", source: "y" },
    { id: "nodate", name: "No date", email: "ann@example.com", phone: null, dateAdded: null, source: "z" },
  ];
  test("finds the pairs, once each, earlier contact first, with the match type and minutes apart", () => {
    const pairs = findDuplicates(contacts, now, { days: 7, windowMinutes: 10 });
    const keys = pairs.map((p) => `${p.a.id}-${p.b.id}:${p.match}:${p.minutesApart}`);
    assert.deepEqual(keys.sort(), ["a-b:email:3", "d-e:both:8"]);
  });
  test("a and c share a phone but are 25 minutes apart, so they are not a pair; old pairs are left out", () => {
    const pairs = findDuplicates(contacts, now, { days: 7, windowMinutes: 10 });
    assert.ok(!pairs.some((p) => p.a.id === "a" && p.b.id === "c"));
    assert.ok(!pairs.some((p) => p.a.id === "old1"));
  });
  test("newest pairs first", () => {
    const pairs = findDuplicates(contacts, now, { days: 7, windowMinutes: 10 });
    assert.equal(pairs[0].b.id, "b");
  });
  test("normalisation: email case and spaces, phone country code and punctuation", () => {
    assert.equal(normEmail(" Ann@Example.com "), "ann@example.com");
    assert.equal(normEmail("not an email"), null);
    assert.equal(normPhone("+1 (555) 123-4567"), "5551234567");
    assert.equal(normPhone("12345"), null);
  });
});
