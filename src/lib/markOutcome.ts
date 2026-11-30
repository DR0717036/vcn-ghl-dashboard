// The "Mark the outcome" list (owner requests 2026-11-24 and 2026-11-30): past
// appointments from the last 30 days whose start time has passed but whose
// calendar status is still open (not Showed / No-show / Cancelled / Invalid),
// one row per appointment (not per contact), oldest first. Each row carries
// the appointment title as GHL shows it, the calendar, the host and, when the
// same contact has a later appointment, that appointment with its status. A
// later appointment that is already marked means this row was probably
// superseded (the contact rebooked and the old slot was never closed), so the
// cards list those rows in a separate "Probably superseded" group under the
// ones that still need marking. Shared by the rep card (filtered to the host)
// and the admin card (every host). Reads the local cache only; marking Showed
// or No-show happens in GHL, never here. No Opportunity Value anywhere.

import { calendarNames, scheduledIn, STATUS_LABEL, TAG_CLASS_LABEL, type Appt } from "@/lib/appointments";
import { addDays } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { contactUrl } from "@/lib/drilldown";
import { userNames } from "@/lib/milestones";

export const MARK_LOOKBACK_DAYS = 30;
/** Calendar statuses that close an appointment; anything else past its start time is unmarked. */
const CLOSED = new Set(["showed", "noshow", "cancelled", "invalid"]);

/** The same contact has another appointment after this one. */
export interface LaterAppt {
  startTime: string;
  /** "marked Showed" / "marked No-show" / "marked Cancelled" / "still scheduled" / "also unmarked". */
  note: string;
  /** True when the later appointment has a closed status, which makes this row probably superseded. */
  marked: boolean;
}

/** One appointment in the Upcoming or Mark the outcome lists. Client-safe, no Opportunity Value. */
export interface ApptListRow {
  id: string;
  contactId: string | null;
  name: string;
  ghlUrl: string | null;
  /** The appointment title GHL shows on the calendar; null until the next sync stores it. */
  title: string | null;
  program: string;
  calendar: string;
  status: string;
  startTime: string;
  /** Past rows: how long since the start time, in days (fractional). */
  overdueDays: number;
  rescheduled: boolean;
  /** The host (the assigned user), by name when the users table knows it. */
  host: string | null;
  later: LaterAppt | null;
  superseded: boolean;
}

function contactNames(ids: (string | null)[]): Map<string, string | null> {
  const list = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  const out = new Map<string, string | null>();
  for (let i = 0; i < list.length; i += 500) {
    const chunk = list.slice(i, i + 500);
    for (const c of getDb().prepare(`SELECT id, name FROM contacts WHERE id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as unknown as { id: string; name: string | null }[]) out.set(c.id, c.name);
  }
  return out;
}

/**
 * Rows for a list of appointments, oldest first. With a pool of appointments
 * (any host) each row is checked for a later appointment of the same contact:
 * the earliest later one that is already marked wins, else the earliest later
 * open one (upcoming or also unmarked). Without a pool, later is null.
 */
export function buildApptRows(appts: Appt[], now: Date, laterPool: Appt[] | null): ApptListRow[] {
  const names = contactNames(appts.map((a) => a.contactId));
  const calendars = calendarNames();
  const users = userNames();
  const nowIso = now.toISOString();
  const byContact = new Map<string, Appt[]>();
  for (const a of laterPool ?? []) {
    if (!a.contactId || a.status === "invalid" || !a.startTime) continue;
    const list = byContact.get(a.contactId) ?? [];
    list.push(a);
    byContact.set(a.contactId, list);
  }
  const laterOf = (a: Appt): LaterAppt | null => {
    if (!laterPool || !a.contactId || !a.startTime) return null;
    const later = (byContact.get(a.contactId) ?? []).filter((b) => b.id !== a.id && (b.startTime ?? "") > (a.startTime ?? "")).sort((x, y) => ((x.startTime ?? "") < (y.startTime ?? "") ? -1 : 1));
    if (later.length === 0) return null;
    const marked = later.find((b) => CLOSED.has(b.status));
    if (marked) return { startTime: marked.startTime ?? "", note: `marked ${STATUS_LABEL[marked.status]}`, marked: true };
    const open = later[0];
    return { startTime: open.startTime ?? "", note: (open.startTime ?? "") >= nowIso ? "still scheduled" : "also unmarked", marked: false };
  };
  const rows = appts.map((a): ApptListRow => {
    const later = laterOf(a);
    return {
      id: a.id,
      contactId: a.contactId,
      name: (a.contactId ? names.get(a.contactId) : null) ?? "(no name)",
      ghlUrl: a.contactId ? contactUrl(a.contactId) : null,
      title: a.title,
      program: TAG_CLASS_LABEL[a.cls],
      calendar: a.calendarId ? (calendars.get(a.calendarId) ?? a.calendarId) : "—",
      status: (a.status === "confirmed" ? "Confirmed" : STATUS_LABEL[a.status]) + (a.status === "other" && a.rawStatus ? ` (${a.rawStatus})` : ""),
      startTime: a.startTime ?? "",
      overdueDays: a.startTime ? Math.max(0, (now.getTime() - Date.parse(a.startTime)) / 86_400_000) : 0,
      rescheduled: Boolean(a.rescheduledAt),
      host: a.hostId ? (users.get(a.hostId) ?? a.hostId) : null,
      later,
      superseded: later?.marked === true,
    };
  });
  rows.sort((a, z) => (a.startTime < z.startTime ? -1 : 1));
  return rows;
}

/**
 * The Mark the outcome list: unmarked appointments from the last
 * MARK_LOOKBACK_DAYS days that started before now, for one host or for all
 * hosts. Later appointments are looked up among every appointment of the same
 * contacts from the start of the window to a year ahead, whoever hosts them.
 */
export function computeMarkList(now: Date, hostId?: string): ApptListRow[] {
  const since = addDays(now, -MARK_LOOKBACK_DAYS).toISOString();
  let past = scheduledIn(since, now.toISOString()).filter((a) => !CLOSED.has(a.status));
  if (hostId) past = past.filter((a) => a.hostId === hostId);
  if (past.length === 0) return [];
  const pool = scheduledIn(since, addDays(now, 366).toISOString());
  return buildApptRows(past, now, pool);
}
