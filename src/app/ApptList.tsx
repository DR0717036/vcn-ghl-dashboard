"use client";

// The appointment lists on the rep and admin Appointments cards (owner
// request 2026-11-30): one row per appointment with the title GHL shows, the
// calendar and the date / time, capped at 8 rows with "Show all N" expanding
// in place. Past mode (Mark the outcome) splits the rows into "Needs marking"
// and, when the same contact has a later appointment already marked,
// "Probably superseded" at the bottom, each row noting that later
// appointment. Links open the contact in GHL; nothing here changes GHL.
// Receives plain rows from the server; no Opportunity Value anywhere.

import { useState } from "react";
import { fmtDateTime, REPORTING_TZ } from "@/lib/dates";
import type { ApptListRow } from "@/lib/markOutcome";

const n = (v: number) => v.toLocaleString("en-US");
const shortDay = new Intl.DateTimeFormat("en-US", { timeZone: REPORTING_TZ, month: "short", day: "numeric" });
export const APPT_LIST_CAP = 8;

function overdue(days: number): string {
  if (days < 1) return `${Math.round(days * 24)}h`;
  const d = Math.round(days);
  return `${n(d)} day${d === 1 ? "" : "s"}`;
}

export default function ApptList({ rows, mode, cap = APPT_LIST_CAP, showHost = false }: { rows: ApptListRow[]; mode: "past" | "upcoming"; cap?: number; showHost?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  if (rows.length === 0) return null;
  const past = mode === "past";
  const needs = past ? rows.filter((r) => !r.superseded) : rows;
  const superseded = past ? rows.filter((r) => r.superseded) : [];
  const ordered = [...needs, ...superseded];
  const shown = expanded ? ordered : ordered.slice(0, cap);
  const shownNeeds = shown.filter((r) => !r.superseded);
  const shownSuperseded = shown.filter((r) => r.superseded);
  const grouped = past && superseded.length > 0;
  const cols = 5 + (past ? 1 : 0) + (showHost ? 1 : 0);

  const groupRow = (label: string, count: number, hidden: number) => (
    <tr className="appt-group">
      <td colSpan={cols}>
        {label} <span className="plan-label">{n(count)}</span>
        {hidden > 0 ? <span className="plan-label appt-group-hidden">· {n(hidden)} more under Show all</span> : null}
      </td>
    </tr>
  );
  const row = (r: ApptListRow) => (
    <tr key={r.id} className={r.superseded ? "appt-superseded" : undefined}>
      <td>
        {r.ghlUrl ? (
          <a className="me-link" href={r.ghlUrl} target="_blank" rel="noreferrer" title="Open the contact in GHL">
            {r.name}
          </a>
        ) : (
          r.name
        )}
      </td>
      <td>
        <div className="appt-title">{r.title ?? "—"}</div>
        <div className="note appt-cal">{r.calendar}</div>
      </td>
      <td>
        {fmtDateTime(r.startTime)}
        {r.rescheduled ? <span className="plan-label">rescheduled</span> : null}
        {r.later ? (
          <div className="note appt-later" title={fmtDateTime(r.later.startTime)}>
            later appt on {shortDay.format(new Date(r.later.startTime))} {r.later.note}
          </div>
        ) : null}
      </td>
      {showHost ? <td>{r.host ?? "—"}</td> : null}
      <td>{r.program}</td>
      <td>{r.status}</td>
      {past ? <td className="num">{overdue(r.overdueDays)}</td> : null}
    </tr>
  );

  return (
    <>
      {past ? <p className="note appt-hint">Each row is one appointment, not one contact — open it in GHL and set Showed or No-show.</p> : null}
      <div className="scroll kpi-body appt-list-wrap">
        <table className="stat-breakdown me-list appt-list">
          <thead>
            <tr>
              <th>Contact</th>
              <th>Appointment</th>
              <th>{past ? "Was scheduled" : "Date / time"}</th>
              {showHost ? <th>Host</th> : null}
              <th>Program</th>
              <th>Status</th>
              {past ? <th className="num">Overdue</th> : null}
            </tr>
          </thead>
          <tbody>
            {grouped ? groupRow("Needs marking", needs.length, needs.length - shownNeeds.length) : null}
            {shownNeeds.map(row)}
            {grouped ? groupRow("Probably superseded", superseded.length, superseded.length - shownSuperseded.length) : null}
            {shownSuperseded.map(row)}
          </tbody>
        </table>
      </div>
      {rows.length > cap ? (
        <div className="appt-list-bar">
          <span className="note">{expanded ? `All ${n(rows.length)} shown` : `Showing ${n(shown.length)} of ${n(rows.length)}`}</span>
          <button type="button" className="kpi-details-btn" onClick={() => setExpanded((v) => !v)}>
            {expanded ? "Show less" : `Show all ${n(rows.length)}`}
          </button>
        </div>
      ) : null}
    </>
  );
}
