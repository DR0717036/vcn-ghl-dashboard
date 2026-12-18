// Semester bookkeeping on the cache (owner rule 2026-12-17, docs/DECISIONS.md
// #117): which contacts a semester's counts must leave out because their
// most recent stage change put them in another semester of the same group
// (Spring Session 1 vs 2), and the list of those contacts for Settings →
// Mapping. Reads the cache only; nothing here touches GHL.

import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { claimedWonStages, groupWonStageIds, semesterOfMilestoneKey, semesters, trackedMilestones, type Semester } from "@/lib/mapping-config";
import { decideExclusions, semesterOfContact, type Exclusion, type SemesterDecision, type SemesterMarker } from "@/lib/semesterRules";

/** The contact's page in GHL (the same link the drilldowns open). */
function ghlContactUrl(contactId: string): string {
  const { locationId } = getEnv();
  const base = (process.env.GHL_APP_BASE_URL?.trim() || "https://app.gohighlevel.com").replace(/\/+$/, "");
  return `${base}/v2/location/${encodeURIComponent(locationId)}/contacts/detail/${encodeURIComponent(contactId)}`;
}

const groupOf = (key: string): string | null => semesterByKeyQuick(key)?.conflictGroup ?? null;
const semesterByKeyQuick = (key: string): Semester | undefined => semesters().find((s) => s.key === key);

/** Every milestone key that belongs to a semester (submitted, accepted, won), with its semester. */
function semesterKeys(): Map<string, Semester> {
  const out = new Map<string, Semester>();
  for (const s of semesters()) for (const k of [s.submittedKey, s.acceptedKey, s.wonKey]) out.set(k, s);
  return out;
}

let memo: { stamp: string; map: Map<string, Exclusion> } | null = null;

/**
 * who → the semester the contact belongs to and the semesters whose counts
 * leave it out. Rebuilt when the milestone events change (cheap: one query
 * over the semester keys' events), so every page render shares it.
 */
export function semesterExclusions(): Map<string, Exclusion> {
  const db = getDb();
  const st = db.prepare(`SELECT COALESCE(MAX(id), 0) AS m, COUNT(*) AS c FROM milestone_events`).get() as { m: number; c: number };
  const stamp = `${st.m}:${st.c}`;
  if (memo && memo.stamp === stamp) return memo.map;
  const keys = semesterKeys();
  const groups = new Set([...keys.values()].map((s) => s.conflictGroup).filter(Boolean));
  const map = new Map<string, Exclusion>();
  if (groups.size > 0 && keys.size > 0) {
    const ks = [...keys.keys()];
    const rows = db
      .prepare(
        `SELECT COALESCE(contact_id, 'opp:' || opportunity_id) AS who, milestone_key, MAX(event_time) AS t
           FROM milestone_events WHERE kind = 'milestone' AND milestone_key IN (${ks.map(() => "?").join(",")})
          GROUP BY who, milestone_key`,
      )
      .all(...ks) as { who: string; milestone_key: string; t: string }[];
    const entries = new Map<string, { semesterKey: string; at: string }[]>();
    for (const r of rows) {
      const s = keys.get(r.milestone_key);
      if (!s) continue;
      const arr = entries.get(r.who) ?? [];
      arr.push({ semesterKey: s.key, at: r.t });
      entries.set(r.who, arr);
    }
    for (const [who, ex] of decideExclusions(entries, groupOf)) map.set(who, ex);
  }
  memo = { stamp, map };
  return map;
}

/** True when `who`'s first entry for this milestone key must not count: the contact belongs to another semester of the same group. */
export function excludedFromMilestone(who: string, milestoneKey: string): boolean {
  const sem = semesterOfMilestoneKey(milestoneKey);
  if (!sem || !sem.conflictGroup) return false;
  const ex = semesterExclusions().get(who);
  return Boolean(ex && ex.excluded.includes(sem.key));
}

export interface SemesterConflictRow {
  contactId: string | null;
  who: string;
  name: string | null;
  ghlUrl: string | null;
  markers: SemesterMarker[];
  decision: SemesterDecision;
  /** The semesters whose counts leave this contact out. */
  excludedFrom: string[];
}

/**
 * Contacts carrying markers of more than one semester (stage entries, the
 * current stage, tags) across every semester, newest decision first. The
 * ones in one conflict group are also the ones the counts exclude; the rest
 * (for example FS2 and Spring Session 1) are listed for information.
 */
export function semesterConflicts(): SemesterConflictRow[] {
  const db = getDb();
  const sems = semesters();
  if (sems.length === 0) return [];
  const keys = semesterKeys();
  const stageOf = new Map<string, { sem: Semester; name: string }>();
  for (const m of trackedMilestones()) {
    const s = keys.get(m.key);
    if (s) stageOf.set(m.stageId, { sem: s, name: m.stageName });
  }
  for (const s of sems) if (s.signedStageId) stageOf.set(s.signedStageId, { sem: s, name: "IAU App Signed" });
  const tagOf = new Map<string, Semester>();
  for (const s of sems) for (const t of s.tags ?? []) tagOf.set(t.toLowerCase(), s);

  const markers = new Map<string, SemesterMarker[]>();
  const push = (who: string, m: SemesterMarker) => {
    const arr = markers.get(who) ?? [];
    arr.push(m);
    markers.set(who, arr);
  };
  const ks = [...keys.keys()];
  const ev = db
    .prepare(
      `SELECT COALESCE(contact_id, 'opp:' || opportunity_id) AS who, milestone_key, stage_id, MAX(event_time) AS t
         FROM milestone_events WHERE kind = 'milestone' AND milestone_key IN (${ks.map(() => "?").join(",")}) GROUP BY who, milestone_key`,
    )
    .all(...ks) as { who: string; milestone_key: string; stage_id: string; t: string }[];
  for (const r of ev) {
    const s = keys.get(r.milestone_key);
    if (s) push(r.who, { semesterKey: s.key, kind: "stage", at: r.t, what: `entered ${stageOf.get(r.stage_id)?.name ?? r.milestone_key}` });
  }
  const stageIds = [...stageOf.keys()];
  const cur = db
    .prepare(`SELECT COALESCE(contact_id, 'opp:' || id) AS who, stage_id, last_stage_change_at FROM opportunities WHERE missing_since IS NULL AND stage_id IN (${stageIds.map(() => "?").join(",")})`)
    .all(...stageIds) as { who: string; stage_id: string; last_stage_change_at: string | null }[];
  for (const r of cur) {
    const st = stageOf.get(r.stage_id);
    if (st) push(r.who, { semesterKey: st.sem.key, kind: "stage", at: r.last_stage_change_at, what: `now in ${st.name}` });
  }
  if (tagOf.size > 0 && markers.size > 0) {
    const ids = [...markers.keys()].filter((w) => !w.startsWith("opp:"));
    const tagRows = ids.length > 0 ? (db.prepare(`SELECT id, tags FROM contacts WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids) as { id: string; tags: string | null }[]) : [];
    for (const r of tagRows) {
      let tags: string[] = [];
      try {
        tags = r.tags ? (JSON.parse(r.tags) as string[]) : [];
      } catch {
        tags = [];
      }
      for (const t of tags) {
        const s = tagOf.get(String(t).toLowerCase());
        if (s) push(r.id, { semesterKey: s.key, kind: "tag", at: null, what: `tag "${t}"` });
      }
    }
  }
  // Contacts marked by tags only never reach `markers` above (they have no stage); they cannot conflict with a stage, so they are left out here.
  const conflicting = [...markers.entries()].filter(([, ms]) => new Set(ms.map((m) => m.semesterKey)).size > 1);
  if (conflicting.length === 0) return [];
  const ids = conflicting.map(([who]) => who).filter((w) => !w.startsWith("opp:"));
  const names = new Map<string, string | null>();
  if (ids.length > 0) for (const r of db.prepare(`SELECT id, name FROM contacts WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids) as { id: string; name: string | null }[]) names.set(r.id, r.name);
  const ex = semesterExclusions();
  return conflicting
    .map(([who, ms]) => {
      const sorted = [...ms].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
      const contactId = who.startsWith("opp:") ? null : who;
      return { contactId, who, name: contactId ? (names.get(contactId) ?? null) : null, ghlUrl: contactId ? ghlContactUrl(contactId) : null, markers: sorted, decision: semesterOfContact(sorted), excludedFrom: ex.get(who)?.excluded ?? [] };
    })
    .sort((a, b) => (b.decision.decidedBy?.at ?? "").localeCompare(a.decision.decidedBy?.at ?? ""));
}

/* ---- "Claimed NGT Won <semester>" stages (decision #118) -------------------------------------------------- */

export interface ClaimedWonRow {
  opportunityId: string;
  contactId: string | null;
  name: string | null;
  ghlUrl: string | null;
  wonAt: string;
  userId: string | null;
}

export interface ClaimedStageSummary {
  stageId: string;
  stageName: string;
  pipelineName: string;
  token: string;
  semesterKey: string | null;
  groupKey: string | null;
  /** Opportunities sitting in the stage now, by status. */
  inStage: number;
  statusWon: number;
  open: number;
  lost: number;
  /**
   * The wons attributed to this stage by the rule: first won in this stage, or status-won and sitting here now with a
   * first won recorded in a stage outside this semester's won stages. These are the wons the rule adds to the semester.
   */
  wonHere: ClaimedWonRow[];
  /** Opportunities now in the stage that first became won in one of the semester's own won stages (Enrolled Won): already counted there, once. */
  wonThenMovedHere: number;
  /** Open (not won) opportunities sitting in the stage: never counted as won — won means status = won. */
  openList: { opportunityId: string; contactId: string | null; name: string | null; ghlUrl: string | null; stageChangedAt: string | null; userId: string | null }[];
}

/** Every Claimed NGT Won stage with what sits in it and what it adds (Settings › Mapping, the reconcile check). */
export function claimedStageSummary(): ClaimedStageSummary[] {
  const db = getDb();
  const firstWon = `SELECT e.opportunity_id, e.contact_id, e.stage_id, e.event_time, e.assigned_to_at_event
                      FROM milestone_events e
                      JOIN (SELECT opportunity_id, MIN(event_time) AS t FROM milestone_events WHERE kind = 'won' GROUP BY opportunity_id) f
                        ON f.opportunity_id = e.opportunity_id AND f.t = e.event_time
                     WHERE e.kind = 'won'`;
  return claimedWonStages().map((c) => {
    const statuses = db.prepare("SELECT status, COUNT(*) AS c FROM opportunities WHERE stage_id = ? AND missing_since IS NULL GROUP BY status").all(c.stageId) as { status: string; c: number }[];
    const count = (st: string) => statuses.find((x) => x.status === st)?.c ?? 0;
    const own = c.groupKey ? groupWonStageIds(c.groupKey) : new Set<string>([c.stageId]);
    const ownButThis = [...own].filter((id) => id !== c.stageId);
    const marks = ownButThis.map(() => "?").join(",");
    // First won here, or sitting here (status won) with a first won outside the semester's own won stages.
    const wonHere = (db.prepare(`SELECT w.opportunity_id, w.contact_id, co.name, w.event_time, w.assigned_to_at_event
         FROM (${firstWon}) w LEFT JOIN contacts co ON co.id = w.contact_id LEFT JOIN opportunities o ON o.id = w.opportunity_id
        WHERE w.stage_id = ? OR (o.stage_id = ? AND o.missing_since IS NULL AND o.status = 'won'${ownButThis.length ? ` AND w.stage_id NOT IN (${marks})` : ""})
        ORDER BY w.event_time ASC`).all(c.stageId, c.stageId, ...ownButThis) as { opportunity_id: string; contact_id: string | null; name: string | null; event_time: string; assigned_to_at_event: string | null }[]).map((r) => ({
      opportunityId: r.opportunity_id,
      contactId: r.contact_id,
      name: r.name,
      ghlUrl: r.contact_id ? ghlContactUrl(r.contact_id) : null,
      wonAt: r.event_time,
      userId: r.assigned_to_at_event,
    }));
    const moved = ownButThis.length
      ? (db.prepare(`SELECT COUNT(*) AS c FROM opportunities o JOIN (${firstWon}) w ON w.opportunity_id = o.id WHERE o.stage_id = ? AND o.missing_since IS NULL AND o.status = 'won' AND w.stage_id IN (${marks})`).get(c.stageId, ...ownButThis) as { c: number })
      : { c: 0 };
    const openList = (db.prepare("SELECT o.id, o.contact_id, co.name, o.last_stage_change_at, o.assigned_to FROM opportunities o LEFT JOIN contacts co ON co.id = o.contact_id WHERE o.stage_id = ? AND o.missing_since IS NULL AND o.status != 'won' AND o.status != 'lost' ORDER BY o.last_stage_change_at").all(c.stageId) as { id: string; contact_id: string | null; name: string | null; last_stage_change_at: string | null; assigned_to: string | null }[]).map((r) => ({
      opportunityId: r.id,
      contactId: r.contact_id,
      name: r.name,
      ghlUrl: r.contact_id ? ghlContactUrl(r.contact_id) : null,
      stageChangedAt: r.last_stage_change_at,
      userId: r.assigned_to,
    }));
    return { stageId: c.stageId, stageName: c.stageName, pipelineName: c.pipelineName, token: c.token, semesterKey: c.semesterKey, groupKey: c.groupKey, inStage: statuses.reduce((s, x) => s + x.c, 0), statusWon: count("won"), open: count("open"), lost: count("lost"), wonHere, wonThenMovedHere: moved.c, openList };
  });
}
