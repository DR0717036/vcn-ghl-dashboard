// Semester rules (docs/DECISIONS.md #117), pure: which semester each metric
// family shows by default and when the outcomes default switches (Dec 31 →
// Jan 1, for accepted / won only), which semester a contact with markers in
// two semesters belongs to (the most recent stage change decides; a tag
// never overrides a stage), which contacts a semester's counts leave out,
// and the window of a semester bounty race (open, final, not started). No
// server, no database: src/lib/semesterRules.ts is imported directly (Node
// strips the types). The counts themselves (rep page = admin table = ledger
// for every semester) are checked against the running server in
// tests/reconcile.test.mjs.

import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const rules = await import(pathToFileURL(path.join(ROOT, "src/lib/semesterRules.ts")).href);

// New York is UTC-5 in December and January, so a New York day starts at 05:00Z and ends at 05:00Z the next day.
const dayStartOf = (day) => new Date(`${day}T05:00:00.000Z`);
const dayEndOf = (day) => {
  const d = dayStartOf(day);
  return new Date(d.getTime() + 24 * 3_600_000);
};

const DEFAULTS = { submissions: "SS2-2027", outcomes: { key: "SS1-2027", through: "2026-12-31", then: "SS2-2027" } };

describe("defaults: Spring Session 2 for submissions now, Spring Session 1 for accepted / won through Dec 31, then Spring Session 2", () => {
  test("on Dec 17, 2026 submissions default to SS2 and outcomes to SS1 (mixed)", () => {
    const d = rules.defaultsAt(DEFAULTS, new Date("2026-12-17T22:00:00Z"), dayEndOf);
    assert.equal(d.submissions, "SS2-2027");
    assert.equal(d.outcomes, "SS1-2027");
    assert.equal(d.mixed, true);
    assert.equal(d.switched, false);
    assert.equal(d.through, "2026-12-31");
  });
  test("at 11:59 PM New York on Dec 31 the outcomes default is still SS1", () => {
    const d = rules.defaultsAt(DEFAULTS, new Date("2027-01-01T04:59:59.000Z"), dayEndOf);
    assert.equal(d.outcomes, "SS1-2027");
    assert.equal(d.switched, false);
  });
  test("at midnight New York on Jan 1, 2027 the outcomes default switches to SS2 and the two families agree", () => {
    const d = rules.defaultsAt(DEFAULTS, new Date("2027-01-01T05:00:00.000Z"), dayEndOf);
    assert.equal(d.outcomes, "SS2-2027");
    assert.equal(d.switched, true);
    assert.equal(d.mixed, false);
  });
  test("the switch touches accepted / won only: submissions stay on SS2 on both sides of it", () => {
    const before = rules.defaultsAt(DEFAULTS, new Date("2026-12-31T12:00:00Z"), dayEndOf);
    const after = rules.defaultsAt(DEFAULTS, new Date("2027-01-02T12:00:00Z"), dayEndOf);
    assert.equal(before.submissions, "SS2-2027");
    assert.equal(after.submissions, "SS2-2027");
  });
  test("without a through date the outcomes default never switches", () => {
    const d = rules.defaultsAt({ submissions: "SS2-2027", outcomes: { key: "SS1-2027" } }, new Date("2028-06-01T00:00:00Z"), dayEndOf);
    assert.equal(d.outcomes, "SS1-2027");
    assert.equal(d.switched, false);
    assert.equal(d.then, null);
  });
});

describe("a contact's semester: the stage or tag names it; with both markers the most recent stage change decides", () => {
  const stage = (semesterKey, at, what = "entered a stage") => ({ semesterKey, kind: "stage", at, what });
  const tag = (semesterKey, what) => ({ semesterKey, kind: "tag", at: null, what });
  test("one SS1 stage entry → SS1, no conflict", () => {
    const d = rules.semesterOfContact([stage("SS1-2027", "2026-12-16T18:58:20.670Z")]);
    assert.equal(d.key, "SS1-2027");
    assert.equal(d.basis, "stage");
    assert.equal(d.conflict, false);
  });
  test("only a spring 2 tag → SS2 by tag", () => {
    const d = rules.semesterOfContact([tag("SS2-2027", 'tag "spring 2"')]);
    assert.deepEqual({ key: d.key, basis: d.basis, conflict: d.conflict }, { key: "SS2-2027", basis: "tag", conflict: false });
  });
  test("submitted SS1 at 18:58, moved to SS2 at 22:23 the same day, tagged spring 1 → SS2 (the later stage change), conflict flagged", () => {
    const d = rules.semesterOfContact([stage("SS1-2027", "2026-12-16T18:58:20.670Z", "entered IAU App Submitted (Spring Session 1)"), stage("SS2-2027", "2026-12-16T22:23:39.632Z", "now in IAU App Submitted (Spring Session 2)"), tag("SS1-2027", 'tag "spring 1"')]);
    assert.equal(d.key, "SS2-2027");
    assert.equal(d.basis, "stage");
    assert.equal(d.conflict, true);
    assert.equal(d.decidedBy.what, "now in IAU App Submitted (Spring Session 2)");
  });
  test("an SS2 tag never overrides an SS1 stage", () => {
    const d = rules.semesterOfContact([stage("SS1-2027", "2026-11-20T10:00:00Z"), tag("SS2-2027", 'tag "spring 2"')]);
    assert.equal(d.key, "SS1-2027");
    assert.equal(d.conflict, true);
  });
  test("tags for both semesters and no stage → undecided, conflict flagged", () => {
    const d = rules.semesterOfContact([tag("SS1-2027", 'tag "spring 1"'), tag("SS2-2027", 'tag "spring 2"')]);
    assert.equal(d.key, null);
    assert.equal(d.basis, null);
    assert.equal(d.conflict, true);
  });
  test("a stage entry with no known time loses to one with a time", () => {
    const d = rules.semesterOfContact([stage("SS2-2027", null), stage("SS1-2027", "2026-12-01T00:00:00Z")]);
    assert.equal(d.key, "SS1-2027");
  });
});

describe("counts leave a contact out of the semester it no longer belongs to (same conflict group only)", () => {
  const groupOf = (k) => (k === "SS1-2027" || k === "SS2-2027" ? "spring-2027" : null);
  test("SS1 then SS2 → excluded from SS1, belongs to SS2", () => {
    const ex = rules.decideExclusions(new Map([["c1", [{ semesterKey: "SS1-2027", at: "2026-12-16T18:58:20Z" }, { semesterKey: "SS2-2027", at: "2026-12-16T22:23:39Z" }]]]), groupOf);
    assert.deepEqual(ex.get("c1"), { decided: "SS2-2027", excluded: ["SS1-2027"] });
  });
  test("SS2 then back to SS1 → excluded from SS2", () => {
    const ex = rules.decideExclusions(new Map([["c1", [{ semesterKey: "SS2-2027", at: "2026-12-15T00:00:00Z" }, { semesterKey: "SS1-2027", at: "2026-12-18T00:00:00Z" }]]]), groupOf);
    assert.deepEqual(ex.get("c1"), { decided: "SS1-2027", excluded: ["SS2-2027"] });
  });
  test("a contact in one semester only is not listed", () => {
    const ex = rules.decideExclusions(new Map([["c1", [{ semesterKey: "SS1-2027", at: "2026-12-01T00:00:00Z" }, { semesterKey: "SS1-2027", at: "2026-12-05T00:00:00Z" }]]]), groupOf);
    assert.equal(ex.size, 0);
  });
  test("FS2 and SS1 are not in one group, so both keep counting the contact", () => {
    const ex = rules.decideExclusions(new Map([["c1", [{ semesterKey: "FS2", at: "2026-10-01T00:00:00Z" }, { semesterKey: "SS1-2027", at: "2026-11-01T00:00:00Z" }]]]), groupOf);
    assert.equal(ex.size, 0);
  });
});

describe("semester bounty race windows (New York days, inclusive end)", () => {
  const HISTORY_START = "2026-10-11T22:46:21.748Z";
  test("the SS1 race (through Dec 31) is open on Dec 17 and counts up to now", () => {
    const now = new Date("2026-12-17T22:00:00Z");
    const w = rules.bountyWindow(null, "2026-12-31", now, HISTORY_START, dayStartOf, dayEndOf);
    assert.equal(w.start, HISTORY_START);
    assert.equal(w.end, now.toISOString());
    assert.deepEqual({ open: w.open, final: w.final, notStarted: w.notStarted }, { open: true, final: false, notStarted: false });
  });
  test("at 11:59 PM New York on Dec 31 the SS1 race is still open", () => {
    const w = rules.bountyWindow(null, "2026-12-31", new Date("2027-01-01T04:59:59Z"), HISTORY_START, dayStartOf, dayEndOf);
    assert.equal(w.final, false);
    assert.equal(w.open, true);
  });
  test("from midnight New York on Jan 1 the SS1 race is final, with its end fixed at that instant", () => {
    const w = rules.bountyWindow(null, "2026-12-31", new Date("2027-01-01T05:00:00Z"), HISTORY_START, dayStartOf, dayEndOf);
    assert.equal(w.final, true);
    assert.equal(w.open, false);
    assert.equal(w.end, "2027-01-01T05:00:00.000Z");
    // Weeks later the final count still ends at the same instant.
    const later = rules.bountyWindow(null, "2026-12-31", new Date("2027-02-01T12:00:00Z"), HISTORY_START, dayStartOf, dayEndOf);
    assert.equal(later.end, "2027-01-01T05:00:00.000Z");
  });
  test("the SS2 race starts on Dec 14 (New York midnight), is open-ended, and was not started on Dec 13", () => {
    const w = rules.bountyWindow("2026-12-14", null, new Date("2026-12-17T22:00:00Z"), HISTORY_START, dayStartOf, dayEndOf);
    assert.equal(w.start, "2026-12-14T05:00:00.000Z");
    assert.equal(w.open, true);
    assert.equal(w.final, false);
    const early = rules.bountyWindow("2026-12-14", null, new Date("2026-12-13T12:00:00Z"), HISTORY_START, dayStartOf, dayEndOf);
    assert.equal(early.notStarted, true);
    assert.equal(early.open, false);
  });
});

describe('"Claimed NGT Won <semester>" stages count as Enrolled / Won for the semester they name (decision #118)', () => {
  const candidates = [
    { key: "FS2", aliases: ["FS2", "Fall Session 2", "FS2 '26", "FS2"] },
    { key: "SS1-2027", aliases: ["SS1-2027", "Spring Session 1", "SS1 '27", "SS1"] },
    { key: "SS2-2027", aliases: ["SS2-2027", "Spring Session 2", "SS2 '27", "SS2"] },
  ];
  test("the semester text is read from the stage name, brackets and spacing aside", () => {
    assert.equal(rules.claimedWonToken("Claimed NGT Won (Spring Session 1)"), "Spring Session 1");
    assert.equal(rules.claimedWonToken("Claimed NGT Won FS2"), "FS2");
    assert.equal(rules.claimedWonToken("  claimed ngt won   fs1 "), "fs1");
    assert.equal(rules.claimedWonToken("Claimed NGT Won - Spring  Session 2"), "Spring Session 2");
  });
  test("other stages are not Claimed stages, and a Claimed stage with no semester text gives null", () => {
    assert.equal(rules.claimedWonToken("Enrolled Won (Spring Session 1)"), null);
    assert.equal(rules.claimedWonToken("NGT Already Connected"), null);
    assert.equal(rules.claimedWonToken("Claimed NGT Won"), null);
    assert.equal(rules.claimedWonToken("Unclaimed NGT Won FS2"), null);
  });
  test("the text maps to the semester by label, key or short name, case ignored; unknown text maps to nothing", () => {
    assert.equal(rules.matchClaimedToken("Spring Session 1", candidates), "SS1-2027");
    assert.equal(rules.matchClaimedToken("spring session 2", candidates), "SS2-2027");
    assert.equal(rules.matchClaimedToken("FS2", candidates), "FS2");
    assert.equal(rules.matchClaimedToken("fall session 2", candidates), "FS2");
    assert.equal(rules.matchClaimedToken("FS1", candidates), null);
    assert.equal(rules.matchClaimedToken("Spring Session 3", candidates), null);
  });
  test("a won is counted once per opportunity at its first won, whichever stage it sits in later", () => {
    // The dashboard's won list keeps the FIRST won transition per opportunity id (MIN(event_time) in SQL, then a
    // seen-set), so a contact won in Enrolled Won and moved to Claimed afterwards stays one won, recorded under
    // Enrolled Won; a contact first marked won while already in Claimed is one won under the Claimed stage. Modelled
    // here on the same rule, against the server in tests/reconcile.test.mjs ("Claimed NGT Won stages").
    const firstWon = (events) => {
      const out = new Map();
      for (const e of [...events].sort((a, b) => a.at.localeCompare(b.at))) if (!out.has(e.opportunityId)) out.set(e.opportunityId, e);
      return out;
    };
    const ENROLLED = "enrolled-fs2";
    const CLAIMED = "claimed-fs2";
    const semesterStages = new Set([ENROLLED, CLAIMED]);
    const won = firstWon([
      { opportunityId: "A", stageId: ENROLLED, at: "2026-10-07T12:00:00Z" },
      { opportunityId: "A", stageId: CLAIMED, at: "2026-11-03T12:00:00Z" }, // moved to Claimed later: not a second won
      { opportunityId: "B", stageId: CLAIMED, at: "2026-10-30T12:00:00Z" }, // first won while already in Claimed
    ]);
    const counted = [...won.values()].filter((e) => semesterStages.has(e.stageId));
    assert.equal(counted.length, 2);
    assert.equal(won.get("A").stageId, ENROLLED);
    assert.equal(won.get("B").stageId, CLAIMED);
  });
});
