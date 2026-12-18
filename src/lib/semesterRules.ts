// Semester rules, pure (owner request 2026-12-17, docs/DECISIONS.md #117):
// which semester each metric shows by default, which semester a contact
// with markers in two semesters belongs to, which contacts a semester's
// counts must leave out, and the window of a semester bounty race. No
// imports, no database, no config: everything comes in as arguments, so
// tests/semesters.test.mjs can import this file directly (Node strips the
// types). New York day boundaries are injected (dayEndOf = the first instant
// after the day) because the date helpers live in another module.

export interface SemesterDefaultsConfig {
  /** The semester the IAU App Submitted figures show when the URL names none. */
  submissions: string;
  /** The semester the IAU App Accepted and Enrolled / Won figures show: `key` through the day `through`, `then` afterwards. */
  outcomes: { key: string; through?: string | null; then?: string | null };
}

export interface DefaultsAt {
  submissions: string;
  outcomes: string;
  /** The last New York day the outcomes default stays on its first semester (null = no switch configured). */
  through: string | null;
  /** The semester the outcomes default switches to after `through` (null = no switch configured). */
  then: string | null;
  /** True while submissions and outcomes default to different semesters. */
  mixed: boolean;
  /** True once the outcomes default has switched. */
  switched: boolean;
}

/** The default semester of each metric family at `now`. `dayEndOf(day)` is the first instant after that New York day. */
export function defaultsAt(cfg: SemesterDefaultsConfig, now: Date, dayEndOf: (day: string) => Date | undefined): DefaultsAt {
  const through = cfg.outcomes.through ?? null;
  const then = cfg.outcomes.then ?? null;
  const end = through ? dayEndOf(through) : undefined;
  const switched = Boolean(end && then && now.getTime() >= end.getTime());
  const outcomes = switched && then ? then : cfg.outcomes.key;
  return { submissions: cfg.submissions, outcomes, through, then, mixed: cfg.submissions !== outcomes, switched };
}

export interface SemesterMarker {
  semesterKey: string;
  /** A stage the contact's opportunity entered or sits in, or a contact tag. */
  kind: "stage" | "tag";
  /** When the stage was entered (ISO); null for tags and for stage entries with no known time. */
  at: string | null;
  /** The stage name or the tag, for display. */
  what: string;
}

export interface SemesterDecision {
  /** The semester the contact belongs to; null when only tags mark it and they disagree. */
  key: string | null;
  basis: "stage" | "tag" | null;
  /** True when the markers name more than one semester. */
  conflict: boolean;
  /** The marker that decided it, when any. */
  decidedBy: SemesterMarker | null;
}

/**
 * The semester a contact belongs to: the stage or tag names it; with markers
 * in two semesters the most recent stage change decides (a tag never
 * overrides a stage). Tags alone decide only when they agree.
 */
export function semesterOfContact(markers: readonly SemesterMarker[]): SemesterDecision {
  const keys = new Set(markers.map((m) => m.semesterKey));
  const conflict = keys.size > 1;
  const stages = markers.filter((m) => m.kind === "stage");
  if (stages.length > 0) {
    let best = stages[0];
    for (const m of stages) if ((m.at ?? "") > (best.at ?? "")) best = m;
    return { key: best.semesterKey, basis: "stage", conflict, decidedBy: best };
  }
  const tagKeys = new Set(markers.filter((m) => m.kind === "tag").map((m) => m.semesterKey));
  if (tagKeys.size === 1) {
    const m = markers.find((x) => x.kind === "tag") ?? null;
    return { key: m?.semesterKey ?? null, basis: "tag", conflict, decidedBy: m };
  }
  return { key: null, basis: null, conflict, decidedBy: null };
}

export interface Exclusion {
  /** The semester the contact belongs to (its most recent stage change). */
  decided: string;
  /** The semesters of the same group whose counts leave the contact out. */
  excluded: string[];
}

/**
 * For every contact with stage entries in more than one semester of one
 * conflict group, the semester it belongs to and the semesters whose counts
 * must leave it out. `groupOf` names a semester's conflict group (null =
 * never exclusive). Contacts in one semester only are not returned.
 */
export function decideExclusions(entries: ReadonlyMap<string, readonly { semesterKey: string; at: string }[]>, groupOf: (semesterKey: string) => string | null | undefined): Map<string, Exclusion> {
  const out = new Map<string, Exclusion>();
  for (const [who, list] of entries) {
    const byGroup = new Map<string, { semesterKey: string; at: string }[]>();
    for (const e of list) {
      const g = groupOf(e.semesterKey);
      if (!g) continue;
      const arr = byGroup.get(g) ?? [];
      arr.push(e);
      byGroup.set(g, arr);
    }
    for (const arr of byGroup.values()) {
      const keys = new Set(arr.map((e) => e.semesterKey));
      if (keys.size < 2) continue;
      let best = arr[0];
      for (const e of arr) if (e.at > best.at) best = e;
      const prev = out.get(who);
      const excluded = [...keys].filter((k) => k !== best.semesterKey);
      out.set(who, prev ? { decided: prev.decided, excluded: [...new Set([...prev.excluded, ...excluded])] } : { decided: best.semesterKey, excluded });
    }
  }
  return out;
}

export interface BountyWindow {
  /** ISO instants: the race counts events at or after `start` and before `end`. */
  start: string;
  end: string;
  /** True once the race's last day has passed (its count is final). */
  final: boolean;
  /** True while the race is running (started and not final). */
  open: boolean;
  /** True before the race's first day. */
  notStarted: boolean;
}

/**
 * The window of a semester bounty race at `now`: from the New York day
 * `from` (or `historyStart`) through the New York day `to` inclusive (or
 * open-ended). `dayStartOf(day)` / `dayEndOf(day)` are that day's first
 * instant and the first instant after it.
 */
export function bountyWindow(from: string | null, to: string | null, now: Date, historyStart: string, dayStartOf: (day: string) => Date | undefined, dayEndOf: (day: string) => Date | undefined): BountyWindow {
  const startDate = from ? dayStartOf(from) : undefined;
  const start = startDate ? startDate.toISOString() : historyStart;
  const endDate = to ? dayEndOf(to) : undefined;
  const final = Boolean(endDate && now.getTime() >= endDate.getTime());
  const end = final && endDate ? endDate.toISOString() : now.toISOString();
  const notStarted = now.toISOString() < start;
  return { start, end, final, open: !final && !notStarted, notStarted };
}

/* ---- "Claimed NGT Won <semester>" stages (decision #118) -------------------------------------------------- */

/**
 * The semester text of a "Claimed NGT Won <semester>" stage name, or null for any other stage: "Claimed NGT Won
 * (Spring Session 1)" → "Spring Session 1", "Claimed NGT Won FS2" → "FS2". Case-insensitive; brackets, dashes and
 * extra spaces around the semester are dropped. Generic on purpose, so a stage GHL adds later is picked up.
 */
export function claimedWonToken(stageName: string): string | null {
  const m = /^\s*claimed\s+ngt\s+won\b\s*[:\-–·]?\s*\(?\s*([^()]*?)\s*\)?\s*$/i.exec(stageName);
  if (!m) return null;
  const token = m[1].replace(/\s+/g, " ").trim();
  return token.length > 0 ? token : null;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** The key of the candidate one of whose aliases equals the token (case and spacing ignored), or null. First match wins. */
export function matchClaimedToken(token: string, candidates: { key: string; aliases: string[] }[]): string | null {
  const t = norm(token);
  for (const c of candidates) if (c.aliases.some((a) => norm(a) === t)) return c.key;
  return null;
}
