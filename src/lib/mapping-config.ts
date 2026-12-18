// Loads config/ghl-mapping.json, the single place where display labels are
// tied to real pipeline and stage IDs. Edit the JSON, not the code, when a
// fiscal year, semester, pipeline, or stage changes.

import raw from "../../config/ghl-mapping.json";
import wonRaw from "../../config/won.json";
import { addDays, fmtDay, parseNyDay } from "@/lib/dates";
import { claimedWonToken, defaultsAt, matchClaimedToken, type SemesterDefaultsConfig } from "@/lib/semesterRules";

export type ProgramKey = "army" | "veteran";

export interface MilestoneMapping {
  key: string;
  program: ProgramKey;
  label: string;
  pipelineId: string;
  stageId: string;
  stageName: string;
  reportingGroup: string;
  reportingGroupBasis: "stage_name" | "contact_tag" | "unverified" | string;
  /** Contact tag that assigns the reporting group, when basis is contact_tag. */
  reportingGroupTag?: string;
  note?: string;
}

export interface StageRef {
  stageId: string;
  stageName: string;
}

export interface MappingConfig {
  timezone: string;
  programs: Record<ProgramKey, { label: string; pipelineId: string; pipelineName: string }>;
  nonProgramPipelines: {
    pipelineId: string;
    pipelineName: string;
    includedIn: string[];
    excludedFrom: string[];
    decision?: string;
  }[];
  milestones: MilestoneMapping[];
  funnelOnlyStages: (StageRef & {
    program: ProgramKey;
    pipelineId: string;
    reportingGroup: string;
    note?: string;
  })[];
  /** Event-tracked stages shown as Primary KPI cards, not as program milestone cards. */
  kpiMilestones: MilestoneMapping[];
  /** Stages read as current-occupancy snapshots (never events). */
  snapshotStages: {
    appointmentConfirmed: (StageRef & { program: ProgramKey; pipelineId: string })[];
  };
  reportingGroups: Record<
    string,
    {
      program: ProgramKey;
      label: string;
      status: string;
      stages?: StageRef[];
      tag?: string;
      relatedTag?: string;
      relatedTags?: string[];
      basis?: string;
    }
  >;
  classificationTags: { army: string[]; veteran: string[]; rule: string };
  calendars: { excludedCalendarIds: string[]; note: string };
  wonRule: string;
  valueLabel: string;
  /** Live dump of every pipeline and stage at generation time. */
  pipelines: { id: string; name: string; stages: { id: string; name: string; position?: number }[] }[];
  /** Veteran semesters the Submissions section can switch between. */
  semesters: { _comment?: string; list: Semester[]; defaults?: SemesterDefaultsConfig };
}

/** One Veteran G.I. Bill semester: its reporting group and the milestone keys of its application path. */
export interface Semester {
  /** Reporting group key, e.g. "FS2" or "SS1-2027". Also the ?semester= URL value. */
  key: string;
  label: string;
  /** Short label for column headers and chart bars. */
  short: string;
  submittedKey: string;
  acceptedKey: string;
  wonKey: string;
  /** The funnel-only "IAU App Signed" stage; null when GHL has none for the semester. */
  signedStageId: string | null;
  /** Contact tags that also mark the semester (informational: the stage names the semester). */
  tags?: string[];
  /** Semesters sharing a group are exclusive: a contact with markers in two of them belongs to the one of its most recent stage change. */
  conflictGroup?: string | null;
  /** The semester's application window (New York days), for labels only. */
  submissionsFrom?: string | null;
  submissionsClosed?: string | null;
  /** Unused since 2026-12-17 (the defaults block decides); kept so an old config still loads. */
  default?: boolean;
}

export type SemesterMetricKind = "submissions" | "outcomes";

/** Every configured semester, the submissions default first, then config order. */
export function semesters(): Semester[] {
  const list = mappingConfig.semesters?.list ?? [];
  const sub = mappingConfig.semesters?.defaults?.submissions;
  return [...list].sort((a, b) => Number(b.key === sub) - Number(a.key === sub));
}

export function semesterByKey(key: string | null | undefined): Semester | undefined {
  if (!key) return undefined;
  const k = key.trim().toLowerCase();
  return semesters().find((s) => s.key.toLowerCase() === k);
}

/** The semester whose submitted, accepted or won milestone key this is. */
export function semesterOfMilestoneKey(milestoneKey: string): Semester | undefined {
  return semesters().find((s) => s.submittedKey === milestoneKey || s.acceptedKey === milestoneKey || s.wonKey === milestoneKey);
}

const nyDayEnd = (day: string): Date | undefined => {
  const d = parseNyDay(day);
  return d ? addDays(d, 1) : undefined;
};

export interface SemesterDefaults {
  /** The semester the IAU App Submitted figures show when the URL names none. */
  submissions: Semester;
  /** The semester the IAU App Accepted and Enrolled / Won figures show when the URL names none. */
  outcomes: Semester;
  /** True while the two differ (Spring Session 2 submissions, Spring Session 1 accepted / won through Dec 31, 2026). */
  mixed: boolean;
  /** The last New York day the outcomes default stays on its first semester, and the semester it switches to; null when no switch is configured. */
  through: string | null;
  then: Semester | null;
  switched: boolean;
}

/**
 * The default semester of each metric family at `now` (config/ghl-mapping.json
 * semesters.defaults; owner rule 2026-12-17): IAU App Submitted figures
 * default to `submissions`; IAU App Accepted and Enrolled / Won figures
 * default to `outcomes.key` through the New York day `outcomes.through` and
 * to `outcomes.then` from the next day on. The dates live in the config.
 */
export function semesterDefaults(now: Date = new Date()): SemesterDefaults {
  const list = semesters();
  if (list.length === 0) throw new Error("config/ghl-mapping.json has no semesters.list entry.");
  const cfg = mappingConfig.semesters?.defaults ?? { submissions: list[0].key, outcomes: { key: list[0].key } };
  const d = defaultsAt(cfg, now, nyDayEnd);
  const pick = (key: string): Semester => {
    const s = semesterByKey(key);
    if (!s) throw new Error(`config/ghl-mapping.json semesters.defaults names "${key}", which is not in semesters.list.`);
    return s;
  };
  const submissions = pick(d.submissions);
  const outcomes = pick(d.outcomes);
  return { submissions, outcomes, mixed: submissions.key !== outcomes.key, through: d.through, then: d.then ? pick(d.then) : null, switched: d.switched };
}

/** The default semester for one metric family (IAU App Submitted = "submissions"; Accepted and Enrolled / Won = "outcomes"). */
export function defaultSemester(kind: SemesterMetricKind = "submissions", now: Date = new Date()): Semester {
  return semesterDefaults(now)[kind];
}

/** The semester named by a ?semester= value, or the family's default when missing or unknown. */
export function semesterFor(key: string | undefined | null, kind: SemesterMetricKind = "submissions", now: Date = new Date()): Semester {
  return semesterByKey(key) ?? defaultSemester(kind, now);
}

/** What a page shows after reading ?semester=: the explicit choice (both families) or each family's default. */
export interface SemesterChoice {
  /** The semester named in the URL, or null when the page shows the defaults. */
  explicit: Semester | null;
  /** The semester of the IAU App Submitted figures. */
  submissions: Semester;
  /** The semester of the IAU App Accepted and Enrolled / Won figures. */
  outcomes: Semester;
  defaults: SemesterDefaults;
  /** The dropdown's value: the explicit key, or "" for the defaults when they differ, or the shared default's key. */
  active: string;
}

export function semesterChoice(key: string | undefined | null, now: Date = new Date()): SemesterChoice {
  const defaults = semesterDefaults(now);
  const explicit = semesterByKey(key) ?? null;
  return {
    explicit,
    submissions: explicit ?? defaults.submissions,
    outcomes: explicit ?? defaults.outcomes,
    defaults,
    active: explicit ? explicit.key : defaults.mixed ? "" : defaults.submissions.key,
  };
}

/** Query-string fragment naming a semester, empty for the defaults (keeps default URLs clean). */
export function semesterQuery(s: Semester | SemesterChoice): string {
  if ("explicit" in s) return s.explicit ? `&semester=${encodeURIComponent(s.explicit.key)}` : "";
  return s.key === semesterDefaults().submissions.key ? "" : `&semester=${encodeURIComponent(s.key)}`;
}

/**
 * A "Claimed NGT Won <semester>" stage (decision #118): an Enrolled / Won contact NGT has already paid for. Any won
 * recorded in one of these stages counts as Enrolled / Won for the semester the stage names, everywhere a semester's
 * Enrolled Won stage counts. Read from the pipelines dump in config/ghl-mapping.json, program pipelines only, by the
 * generic name pattern, so a stage GHL adds later is picked up at the next mapping refresh.
 */
export interface ClaimedWonStage {
  stageId: string;
  stageName: string;
  pipelineId: string;
  pipelineName: string;
  /** The semester text in the stage name, e.g. "Spring Session 1" or "FS2". */
  token: string;
  /** The configured semester (semesters.list) the token names, when it is one. */
  semesterKey: string | null;
  /** The reporting group the token names (the semester's key, or a historical group such as FS1); null when nothing matches. */
  groupKey: string | null;
}

let claimedCache: ClaimedWonStage[] | null = null;
export function claimedWonStages(): ClaimedWonStage[] {
  if (claimedCache) return claimedCache;
  const programPipelines = new Set([mappingConfig.programs.army.pipelineId, mappingConfig.programs.veteran.pipelineId]);
  const semCands = semesters().map((s) => ({ key: s.key, aliases: [s.key, s.label, s.short, s.short.replace(/\s*'\d\d$/, "")] }));
  const groupCands = Object.entries(mappingConfig.reportingGroups).map(([key, g]) => ({ key, aliases: [key, g.label, g.label.replace(/\s*\(.*\)\s*$/, "")] }));
  const out: ClaimedWonStage[] = [];
  for (const p of mappingConfig.pipelines) {
    if (!programPipelines.has(p.id)) continue;
    for (const s of p.stages) {
      const token = claimedWonToken(s.name);
      if (token === null) continue;
      const semesterKey = matchClaimedToken(token, semCands);
      const groupKey = semesterKey ?? matchClaimedToken(token, groupCands);
      out.push({ stageId: s.id, stageName: s.name, pipelineId: p.id, pipelineName: p.name, token, semesterKey, groupKey });
    }
  }
  claimedCache = out;
  return out;
}

/** The Claimed NGT Won stage ids that belong to a semester or reporting group key. */
export function claimedWonStageIdsFor(key: string): string[] {
  return claimedWonStages().filter((c) => c.semesterKey === key || c.groupKey === key).map((c) => c.stageId);
}

/**
 * Every won stage of a semester / reporting group: its Enrolled Won stage (the semester's won milestone, config/won.json
 * close-rate groups and past semesters) plus its Claimed NGT Won stages. Used to decide whether a won first recorded
 * in some stage already belongs to the group a Claimed stage names.
 */
export function groupWonStageIds(groupKey: string): Set<string> {
  const ids = new Set<string>(claimedWonStageIdsFor(groupKey));
  const sem = semesters().find((s) => s.key === groupKey);
  if (sem) {
    const m = trackedMilestones().find((x) => x.key === sem.wonKey);
    if (m) ids.add(m.stageId);
  }
  const w = wonRaw as unknown as { closeRateGroups?: { key: string; wonStageIds: string[] }[]; pastSemesters?: { group: string; wonStageId: string }[] };
  for (const g of w.closeRateGroups ?? []) if (g.key === groupKey) for (const id of g.wonStageIds) ids.add(id);
  for (const p of w.pastSemesters ?? []) if (p.group === groupKey) ids.add(p.wonStageId);
  return ids;
}

/**
 * Every stage id a won of one semester / group may have been recorded in: its Enrolled Won stage first, then its
 * Claimed NGT Won stages. The group is the milestone's reporting group when not given.
 */
export function wonStageAliases(primaryStageId: string, groupKey?: string | null): string[] {
  const g = groupKey ?? trackedMilestones().find((m) => m.stageId === primaryStageId)?.reportingGroup ?? null;
  return [...new Set([primaryStageId, ...(g ? claimedWonStageIdsFor(g) : [])])];
}

export interface SemesterOption {
  key: string;
  /** Full name, e.g. "Spring Session 2" (the tooltip and the menu's description line). */
  label: string;
  /** What the control shows: "Current", "SS2 '27", "FS2 '26". */
  short: string;
  /** One line under the name in the menu: what the option is the default for, its application window. */
  description: string;
  isDefault: boolean;
}

/** The dropdown's options: one per semester, plus a "current defaults" entry while the two families default to different semesters. */
export function semesterPickerOptions(choice: SemesterChoice): SemesterOption[] {
  const d = choice.defaults;
  const dayText = (day: string) => {
    const p = parseNyDay(day);
    return p ? fmtDay(p) : day;
  };
  const list: SemesterOption[] = semesters().map((s) => {
    const role = !d.mixed && s.key === d.submissions.key ? "default for every Veteran figure" : d.mixed && s.key === d.submissions.key ? "default for IAU App Submitted" : d.mixed && s.key === d.outcomes.key ? `default for Accepted and Enrolled / Won${d.through ? ` through ${dayText(d.through)}` : ""}` : null;
    const window = s.submissionsClosed ? `applications closed ${dayText(s.submissionsClosed)}` : s.submissionsFrom ? `applications since ${dayText(s.submissionsFrom)}` : null;
    return { key: s.key, label: s.label, short: s.short, description: [role, window].filter(Boolean).join(" · ") || "selectable for every Veteran figure", isDefault: !d.mixed && s.key === d.submissions.key };
  });
  if (!d.mixed) return list;
  return [{ key: "", label: "Current defaults", short: "Current", description: `${d.submissions.short} for submissions · ${d.outcomes.short} for accepted / won${d.through ? ` through ${dayText(d.through)}` : ""}`, isDefault: true }, ...list];
}

/** One line saying what the defaults are right now, for hints and notes. */
export function semesterDefaultsText(d: SemesterDefaults = semesterDefaults()): string {
  if (!d.mixed) return `${d.submissions.label} is the default for every Veteran figure.`;
  const through = d.through ? parseNyDay(d.through) : undefined;
  return `${d.submissions.label} is the default for IAU App Submitted figures; ${d.outcomes.label} is the default for IAU App Accepted and Enrolled / Won${through ? ` through ${fmtDay(through)}` : ""}${d.then ? `, then ${d.then.label}` : ""}.`;
}

/** Every contact tag the dashboard relies on, with what it is used for. */
export function mappedTags(): { tag: string; use: string }[] {
  const out: { tag: string; use: string }[] = [];
  for (const t of mappingConfig.classificationTags.army) out.push({ tag: t, use: "Classification: Army" });
  for (const t of mappingConfig.classificationTags.veteran) out.push({ tag: t, use: "Classification: Veteran" });
  for (const [key, g] of Object.entries(mappingConfig.reportingGroups)) {
    if (g.tag) out.push({ tag: g.tag, use: `Reporting group ${key} (${g.label})` });
    if (g.relatedTag) out.push({ tag: g.relatedTag, use: `Related to ${key} (informational; group comes from stage name)` });
    for (const t of g.relatedTags ?? []) out.push({ tag: t, use: `Related to ${key} (informational; group comes from stage name)` });
  }
  return out;
}

export const mappingConfig = raw as unknown as MappingConfig;

/** Every stage whose entries are recorded as milestone events: the six program milestones plus KPI-only ones. */
export function trackedMilestones(): MilestoneMapping[] {
  return [...mappingConfig.milestones, ...mappingConfig.kpiMilestones];
}

export function milestoneForStage(stageId: string): MilestoneMapping | undefined {
  return trackedMilestones().find((m) => m.stageId === stageId);
}

export function funnelOnlyForStage(stageId: string) {
  return mappingConfig.funnelOnlyStages.find((s) => s.stageId === stageId);
}
