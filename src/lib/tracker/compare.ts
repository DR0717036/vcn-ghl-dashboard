// Compares one rep's tracker tab with the dashboard's submission ledger
// (owner request 2026-11-30). Reference only: nothing here changes a
// dashboard number; the ledger stays the single source for every count.
//
// Matching rule: a logged row and a counted submission are the same
// submission when the phone or the email agree, or the names agree (exact,
// same last name with the same first initial, or within a small spelling
// distance), and the two dates are at most `dateToleranceDays` apart. Each
// side is used once. What is left on either side is a mismatch with a likely
// reason worked out from the cache (never from a live GHL call).

import { getDb, readSnapshots } from "@/lib/db";
import { contactUrl } from "@/lib/drilldown";
import { nyDayKey } from "@/lib/dates";
import { mappingConfig, semesters, trackedMilestones } from "@/lib/mapping-config";
import { userNames } from "@/lib/milestones";
import { salesReps } from "@/lib/reps";
import { ledgerEventLabel, submissionLedger, type LedgerEntry } from "@/lib/submissions";
import { HISTORY_START } from "@/lib/sync/core";
import { KEY_PREFIX, type PipelinesSnapshot } from "@/lib/sync/mapping";
import type { SheetRow } from "./sheet";

import type { MatchedRow, MismatchRow, MonthCounts, ReasonKind, RepCompare } from "./types";

export { REASON_LABELS } from "./types";
export type { MatchedRow, MismatchRow, MonthCounts, ReasonKind, RepCompare } from "./types";

// ---- identity helpers ------------------------------------------------------------

export const normName = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function phoneKey(s: string | null | undefined): string | null {
  const d = (s ?? "").replace(/\D/g, "");
  const t = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return t.length === 10 ? t : null;
}

export function emailKey(s: string | null | undefined): string | null {
  const e = (s ?? "").trim().toLowerCase();
  return e.includes("@") ? e : null;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** 1 = same name; 0.9 = same last name and first initial, or one first name starts the other; 0.85 = a small spelling difference; 0 = different people. */
export function nameScore(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ta = a.split(" ");
  const tb = b.split(" ");
  if (ta.length > 1 && tb.length > 1 && [...ta].sort().join(" ") === [...tb].sort().join(" ")) return 0.95;
  const lastA = ta[ta.length - 1];
  const lastB = tb[tb.length - 1];
  if (lastA === lastB && ta.length > 1 && tb.length > 1) {
    const fa = ta[0];
    const fb = tb[0];
    if (fa === fb || fa[0] === fb[0] || fa.startsWith(fb) || fb.startsWith(fa)) return 0.9;
  }
  if (levenshtein(a, b) <= Math.max(2, Math.floor(Math.min(a.length, b.length) * 0.15))) return 0.85;
  return 0;
}

const dayMs = (d: string): number => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
export const dayDiff = (a: string, b: string): number => Math.round(Math.abs(dayMs(a) - dayMs(b)) / 86_400_000);
const fmtDayKey = (d: string): string => new Date(dayMs(d)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

// ---- cache lookups shared by every rep in one check ---------------------------------

interface ContactRow {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  tags: string | null;
}

interface OppRow {
  id: string;
  contact_id: string | null;
  pipeline_id: string;
  stage_id: string;
  status: string;
  assigned_to: string | null;
}

export interface CompareContext {
  now: Date;
  /** The two compared months, YYYY-MM, oldest first. */
  monthKeys: string[];
  /** First day of the older month and today, YYYY-MM-DD. */
  startDay: string;
  endDay: string;
  tolerance: number;
  /** Every counted submission since history began, every user (for owner and date checks). */
  ledgerAll: LedgerEntry[];
  /** Counted submissions inside the compared months, every user. */
  ledgerWindow: LedgerEntry[];
  contacts: Map<string, ContactRow>;
  byPhone: Map<string, string[]>;
  byEmail: Map<string, string[]>;
  byName: Map<string, string[]>;
  names: Map<string, string>;
  stageName: Map<string, string>;
  pipelineName: Map<string, string>;
  /** Every logged row on every compared tab (for "logged on another tab"). */
  allSheetRows: SheetRow[];
}

const push = (m: Map<string, string[]>, k: string | null, v: string) => {
  if (!k) return;
  const a = m.get(k);
  if (a) a.push(v);
  else m.set(k, [v]);
};

export function buildContext(now: Date, windowStart: Date, allSheetRows: SheetRow[], tolerance: number): CompareContext {
  const db = getDb();
  const contacts = new Map<string, ContactRow>();
  const byPhone = new Map<string, string[]>();
  const byEmail = new Map<string, string[]>();
  const byName = new Map<string, string[]>();
  for (const c of db.prepare(`SELECT id, name, email, phone, tags FROM contacts`).all() as unknown as ContactRow[]) {
    contacts.set(c.id, c);
    push(byPhone, phoneKey(c.phone), c.id);
    push(byEmail, emailKey(c.email), c.id);
    if (c.name) push(byName, normName(c.name), c.id);
  }
  const stageName = new Map<string, string>();
  const pipelineName = new Map<string, string>();
  for (const p of mappingConfig.pipelines) {
    pipelineName.set(p.id, p.name);
    for (const s of p.stages ?? []) stageName.set(s.id, s.name);
  }
  // Stages added in GHL after the mapping file was generated: take their names from the live pipelines snapshot (Mapping sync).
  const snap = readSnapshots(KEY_PREFIX).find((r) => r.key === KEY_PREFIX + "pipelines");
  if (snap?.ok && snap.payload) {
    try {
      for (const p of (JSON.parse(snap.payload) as PipelinesSnapshot).pipelines) {
        if (!pipelineName.has(p.id)) pipelineName.set(p.id, p.name);
        for (const s of p.stages) if (!stageName.has(s.id)) stageName.set(s.id, `${s.name} (not in config/ghl-mapping.json)`);
      }
    } catch {
      // an unreadable snapshot only means ids stay ids
    }
  }
  const startDay = nyDayKey(windowStart);
  const endDay = nyDayKey(now);
  const monthKeys = [...new Set([startDay.slice(0, 7), endDay.slice(0, 7)])];
  return {
    now,
    monthKeys,
    startDay,
    endDay,
    tolerance,
    ledgerAll: submissionLedger(new Date(HISTORY_START), now),
    ledgerWindow: submissionLedger(windowStart, now),
    contacts,
    byPhone,
    byEmail,
    byName,
    names: userNames(),
    stageName,
    pipelineName,
    allSheetRows,
  };
}

// ---- the comparison --------------------------------------------------------------------

interface Side {
  phone: string | null;
  email: string | null;
  name: string;
  day: string;
}

function ledgerSide(e: LedgerEntry, ctx: CompareContext): Side {
  const c = e.contactId ? ctx.contacts.get(e.contactId) : undefined;
  return { phone: phoneKey(c?.phone), email: emailKey(c?.email), name: normName(c?.name ?? ""), day: nyDayKey(new Date(e.time)) };
}

const sheetSide = (r: SheetRow): Side => ({ phone: phoneKey(r.phone), email: emailKey(r.email), name: normName(`${r.firstName} ${r.lastName}`), day: r.day ?? "" });

function identity(a: Side, b: Side): { strong: "phone" | "email" | null; name: number } {
  const strong = a.phone && a.phone === b.phone ? "phone" : a.email && a.email === b.email ? "email" : null;
  return { strong, name: nameScore(a.name, b.name) };
}

function userLabel(ctx: CompareContext, userId: string | null): string {
  if (!userId) return "nobody (unassigned)";
  return salesReps.find((r) => r.userId === userId)?.name ?? ctx.names.get(userId) ?? userId;
}

export function compareRep(rep: { userId: string; name: string }, tab: string, gid: string | null, tabRows: SheetRow[], unreadableDates: number, ctx: CompareContext): RepCompare {
  const months: Record<string, MonthCounts> = {};
  for (const k of ctx.monthKeys) months[k] = { matched: 0, sheetOnly: 0, dashboardOnly: 0 };
  const bump = (day: string | null, what: keyof MonthCounts) => {
    const k = day?.slice(0, 7);
    if (k && months[k]) months[k][what]++;
  };

  const sheetRows = tabRows.filter((r) => r.day !== null && r.day >= ctx.startDay && r.day <= ctx.endDay);
  const unreadable = tabRows.filter((r) => r.day === null);
  const ledger = ctx.ledgerWindow.filter((e) => e.userId === rep.userId);

  // Greedy best-first pairing.
  type Cand = { s: number; sheet: number; led: number; by: "phone" | "email" | "name" };
  const cands: Cand[] = [];
  const sides = ledger.map((e) => ledgerSide(e, ctx));
  sheetRows.forEach((r, si) => {
    const a = sheetSide(r);
    sides.forEach((b, li) => {
      const dd = dayDiff(a.day, b.day);
      if (dd > ctx.tolerance) return;
      const id = identity(a, b);
      if (!id.strong && id.name < 0.85) return;
      cands.push({ s: (id.strong ? 2 : 0) + id.name - dd / 100, sheet: si, led: li, by: id.strong ?? "name" });
    });
  });
  cands.sort((x, y) => y.s - x.s);
  const usedSheet = new Set<number>();
  const usedLed = new Set<number>();
  const matched: MatchedRow[] = [];
  for (const c of cands) {
    if (usedSheet.has(c.sheet) || usedLed.has(c.led)) continue;
    usedSheet.add(c.sheet);
    usedLed.add(c.led);
    const r = sheetRows[c.sheet];
    const e = ledger[c.led];
    matched.push({ name: `${r.firstName} ${r.lastName}`, sheetDay: r.day as string, dashboardDay: sides[c.led].day, program: ledgerEventLabel(e), matchedBy: c.by });
    bump(r.day, "matched");
  }

  const mismatches: MismatchRow[] = [];
  const base = (name: string) => ({ userId: rep.userId, repName: rep.name, name });

  // Logged but not counted.
  sheetRows.forEach((r, si) => {
    if (usedSheet.has(si)) return;
    const name = `${r.firstName} ${r.lastName}`;
    const where = `${r.week || "week ?"} · slot ${r.slot || "?"} · sheet stage "${r.stage || "—"}"${r.semester ? ` · ${r.semester}` : ""}${r.fiscalYear ? ` · ${r.fiscalYear}` : ""}`;
    const why = sheetOnlyReason(r, rep.userId, ctx, usedLedgerContacts(ledger, usedLed));
    mismatches.push({ side: "sheet_only", key: `s|${rep.userId}|${normName(name)}|${r.day}`, ...base(name), day: r.day, program: r.type || "—", detail: where, ...why });
    bump(r.day, "sheetOnly");
  });
  for (const r of unreadable) {
    const name = `${r.firstName} ${r.lastName}`;
    mismatches.push({ side: "sheet_only", key: `s|${rep.userId}|${normName(name)}|${r.dateText}`, ...base(name), day: null, program: r.type || "—", detail: `${r.week || "week ?"} · slot ${r.slot || "?"} · Submission Date "${r.dateText}"`, reasonKind: "unreadable_date", reason: `The Submission Date cell "${r.dateText}" could not be read as a date, so the row could not be compared.`, contactId: null, ghlUrl: null });
  }

  // Counted but not logged.
  const matchedLedger = [...usedLed].map((li) => ({ side: sides[li], e: ledger[li] }));
  ledger.forEach((e, li) => {
    if (usedLed.has(li)) return;
    const side = sides[li];
    const c = e.contactId ? ctx.contacts.get(e.contactId) : undefined;
    const name = c?.name?.trim() || `(contact ${e.contactId ?? e.opportunityId})`;
    const nowStage = currentStageOf(e.opportunityId, ctx);
    const why = dashboardOnlyReason(side, e, tab, tabRows, ctx, matchedLedger);
    mismatches.push({
      side: "dashboard_only",
      key: `d|${rep.userId}|${e.who}|${e.key}`,
      ...base(name),
      day: side.day,
      program: ledgerEventLabel(e),
      detail: `now in "${nowStage ?? "unknown stage"}"`,
      reasonKind: why.reasonKind,
      reason: why.reason,
      contactId: e.contactId,
      ghlUrl: e.contactId ? contactUrl(e.contactId) : null,
    });
    bump(side.day, "dashboardOnly");
  });

  return { userId: rep.userId, repName: rep.name, tab, gid, sheetRows: sheetRows.length, dashboardRows: ledger.length, matched, mismatches, months, unreadableDates };
}

function usedLedgerContacts(ledger: LedgerEntry[], used: Set<number>): Set<string> {
  const s = new Set<string>();
  ledger.forEach((e, i) => {
    if (used.has(i)) s.add(e.who);
  });
  return s;
}

/** A stage's name, or a plain note when the id is unknown to the mapping and the live snapshot. */
const stageLabel = (ctx: CompareContext, stageId: string): string => ctx.stageName.get(stageId) ?? `an unmapped stage (id ${stageId})`;

function currentStageOf(opportunityId: string, ctx: CompareContext): string | null {
  const o = getDb().prepare(`SELECT stage_id, status FROM opportunities WHERE id = ?`).get(opportunityId) as { stage_id: string; status: string } | undefined;
  if (!o) return null;
  return `${stageLabel(ctx, o.stage_id)}${o.status && o.status !== "open" ? ` (${o.status})` : ""}`;
}

/** Stage ids that count as "reached a submission stage" for a program: the mapped milestone stages plus any later application stage in that pipeline. */
function reachedStageIds(program: "army" | "veteran"): Set<string> {
  const ids = new Set<string>();
  for (const m of trackedMilestones()) if (m.program === program) ids.add(m.stageId);
  if (program === "veteran") {
    for (const s of semesters()) if (s.signedStageId) ids.add(s.signedStageId);
    const pipe = mappingConfig.pipelines.find((p) => p.id === mappingConfig.programs.veteran.pipelineId);
    for (const s of pipe?.stages ?? []) if (/iau app(lication)? (submitted|accepted|signed)|enrolled/i.test(s.name)) ids.add(s.id);
  }
  return ids;
}

type Why = { reasonKind: ReasonKind; reason: string; contactId: string | null; ghlUrl: string | null };

function sheetOnlyReason(r: SheetRow, userId: string, ctx: CompareContext, consumedWho: Set<string>): Why {
  const a = sheetSide(r);
  const ids = new Set<string>([...(a.phone ? ctx.byPhone.get(a.phone) ?? [] : []), ...(a.email ? ctx.byEmail.get(a.email) ?? [] : []), ...(ctx.byName.get(a.name) ?? [])]);
  if (ids.size === 0) return { reasonKind: "not_in_ghl", reason: "No GHL contact has this phone, email or name. Check the spelling on the sheet, or the lead was never created in GHL.", contactId: null, ghlUrl: null };
  const first = [...ids][0];
  const link = { contactId: first, ghlUrl: contactUrl(first) };

  // Does the dashboard count this contact at all?
  const entries = ctx.ledgerAll.filter((e) => e.contactId && ids.has(e.contactId));
  if (entries.length > 0) {
    const mine = entries.filter((e) => e.userId === userId);
    if (mine.length > 0) {
      const near = mine.map((e) => ({ e, d: nyDayKey(new Date(e.time)) })).sort((x, y) => dayDiff(x.d, a.day) - dayDiff(y.d, a.day))[0];
      const dd = dayDiff(near.d, a.day);
      if (dd <= ctx.tolerance && consumedWho.has(near.e.who)) return { reasonKind: "duplicate_log", reason: `Logged more than once; the dashboard counts one ${ledgerEventLabel(near.e)} per contact (${fmtDayKey(near.d)}), and that one is already matched to another row on this tab.`, ...link };
      return { reasonKind: "date_off", reason: `The dashboard counts ${ledgerEventLabel(near.e)} for this contact on ${fmtDayKey(near.d)}, ${dd} day${dd === 1 ? "" : "s"} from the logged ${fmtDayKey(a.day)} (tolerance ${ctx.tolerance}).`, ...link };
    }
    const other = entries[0];
    return { reasonKind: "different_owner", reason: `The dashboard credits ${userLabel(ctx, other.userId)} for ${ledgerEventLabel(other)} on ${fmtDayKey(nyDayKey(new Date(other.time)))}: that user owned the opportunity when it reached the stage.`, ...link };
  }

  // Never counted: look at the contact's opportunities.
  const marks = [...ids].map(() => "?").join(",");
  const opps = getDb().prepare(`SELECT id, contact_id, pipeline_id, stage_id, status, assigned_to FROM opportunities WHERE contact_id IN (${marks}) AND missing_since IS NULL`).all(...ids) as unknown as OppRow[];
  const typeText = r.type.trim().toLowerCase();
  const program: "army" | "veteran" | null = typeText.startsWith("army") ? "army" : typeText.startsWith("vet") ? "veteran" : null;
  const wantPipe = program ? mappingConfig.programs[program].pipelineId : null;
  const inPipe = wantPipe ? opps.filter((o) => o.pipeline_id === wantPipe) : opps.filter((o) => o.pipeline_id === mappingConfig.programs.army.pipelineId || o.pipeline_id === mappingConfig.programs.veteran.pipelineId);
  if (inPipe.length === 0) {
    if (opps.length > 0) {
      const o = opps[0];
      return { reasonKind: "wrong_pipeline", reason: `The contact's only opportunity is in the ${ctx.pipelineName.get(o.pipeline_id) ?? "another"} pipeline ("${stageLabel(ctx, o.stage_id)}"), not the ${program ? mappingConfig.programs[program].pipelineName : "program"} pipeline.`, ...link };
    }
    return { reasonKind: "no_opportunity", reason: `The contact exists in GHL but has no opportunity in the ${program ? mappingConfig.programs[program].pipelineName : "Army or Veteran"} pipeline, so no stage can be counted.`, ...link };
  }
  const o = inPipe[0];
  const prog: "army" | "veteran" = program ?? (o.pipeline_id === mappingConfig.programs.army.pipelineId ? "army" : "veteran");
  const reached = reachedStageIds(prog);
  const history = (getDb().prepare(`SELECT DISTINCT stage_id FROM opportunity_history WHERE opportunity_id = ?`).all(o.id) as { stage_id: string }[]).map((h) => h.stage_id);
  const touched = reached.has(o.stage_id) || history.some((s) => reached.has(s));
  const stageText = `"${stageLabel(ctx, o.stage_id)}"${o.status && o.status !== "open" ? ` (${o.status})` : ""}`;
  const owner = o.assigned_to !== userId ? ` · owned by ${userLabel(ctx, o.assigned_to)} in GHL` : "";
  if (touched) {
    if (prog === "army") {
      const tag = mappingConfig.reportingGroups.FY27?.tag ?? "fy27";
      const c = ctx.contacts.get(o.contact_id ?? "");
      const tags = (c?.tags ? (JSON.parse(c.tags) as string[]) : []).map((t) => t.toLowerCase());
      if (!tags.includes(tag)) return { reasonKind: "missing_tag", reason: `The opportunity is in ${stageText} but the contact has no "${tag}" tag, so the CA 101 is outside reporting group FY27 and is not counted${owner}.`, ...link };
    }
    return { reasonKind: "no_event", reason: `The opportunity is in ${stageText} but no stage-entry event is on record: it moved there before milestone tracking began or while the sync was off, so the dashboard cannot date it${owner}.`, ...link };
  }
  return { reasonKind: "wrong_stage", reason: `The opportunity is still in ${stageText} in GHL, which is not a submission stage${owner}.`, ...link };
}

function dashboardOnlyReason(side: Side, e: LedgerEntry, tab: string, tabRows: SheetRow[], ctx: CompareContext, matchedLedger: { side: Side; e: LedgerEntry }[]): { reasonKind: ReasonKind; reason: string } {
  const same = (r: SheetRow) => {
    const id = identity(side, sheetSide(r));
    return Boolean(id.strong) || id.name >= 0.85;
  };
  // The same person already matched a sheet row through another counted submission: a second semester or program,
  // or two GHL contact records for one person.
  const twin = matchedLedger.find((m) => {
    const id = identity(side, m.side);
    return Boolean(id.strong) || id.name >= 0.85;
  });
  if (twin) {
    const sameContact = twin.e.who === e.who;
    return {
      reasonKind: "counted_twice",
      reason: sameContact
        ? `The dashboard also counts ${ledgerEventLabel(twin.e)} for this contact on ${fmtDayKey(twin.side.day)}, and the sheet row matched that one; the tracker logs one row per person while the dashboard counts one entry per program or semester.`
        : `The dashboard also counts ${ledgerEventLabel(twin.e)} on ${fmtDayKey(twin.side.day)} for another GHL contact with the same ${identity(side, twin.side).strong ?? "name"}, and the sheet row matched that one: GHL likely holds two contact records for one person.`,
    };
  }
  // Same person on this tab, but outside the date tolerance.
  const here = tabRows.filter((r) => r.day && same(r)).sort((x, y) => dayDiff(x.day as string, side.day) - dayDiff(y.day as string, side.day));
  if (here.length > 0) {
    const r = here[0];
    const dd = dayDiff(r.day as string, side.day);
    return { reasonKind: "date_off", reason: `Logged on this tab with Submission Date ${fmtDayKey(r.day as string)}, ${dd} day${dd === 1 ? "" : "s"} from the dashboard's ${fmtDayKey(side.day)} (tolerance ${ctx.tolerance}).` };
  }
  const elsewhere = ctx.allSheetRows.filter((r) => r.tab !== tab && r.day && same(r)).sort((x, y) => dayDiff(x.day as string, side.day) - dayDiff(y.day as string, side.day));
  if (elsewhere.length > 0) {
    const r = elsewhere[0];
    return { reasonKind: "other_tab", reason: `Logged on the "${r.tab}" tab (${fmtDayKey(r.day as string)}), not on this rep's tab; the dashboard credits the opportunity owner at the event.` };
  }
  return { reasonKind: "not_logged", reason: `Counted by the dashboard (${ledgerEventLabel(e)} on ${fmtDayKey(side.day)}) but not logged on the tracker tab.` };
}
