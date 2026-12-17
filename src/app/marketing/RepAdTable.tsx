"use client";

// Rep-by-ad breakout (owner request 2026-12-17; docs/DECISIONS.md #110):
// the leads created in the range by the rep who owns them and the ad they
// came from, with appointments booked and held, submissions and wons to
// date and lost, so a bad ad can be told from slow follow-up. Admins only
// (the page). Counts only; no Opportunity Value.

import { useMemo, useState } from "react";
import { n } from "@/lib/marketing/format";
import type { RepAdRow } from "@/lib/marketing/outcomes";

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
const TOP = 40;

export default function RepAdTable({ rows, reps, rangeLabel }: { rows: RepAdRow[]; reps: string[]; rangeLabel: string }) {
  const [rep, setRep] = useState<string>("");
  const [expanded, setExpanded] = useState(false);
  const list = useMemo(() => (rep ? rows.filter((r) => r.rep === rep) : rows), [rows, rep]);
  const t = list.reduce((s, r) => ({ leads: s.leads + r.leads, army: s.army + r.army, veteran: s.veteran + r.veteran, unknown: s.unknown + r.unknown, appointments: s.appointments + r.appointments, held: s.held + r.held, submissions: s.submissions + r.submissions, won: s.won + r.won, lost: s.lost + r.lost }), { leads: 0, army: 0, veteran: 0, unknown: 0, appointments: 0, held: 0, submissions: 0, won: 0, lost: 0 });
  const shown = expanded ? list : list.slice(0, TOP);
  return (
    <div className="mkt-repad" data-mkt-repad-rows={rows.length} data-mkt-repad-leads={rows.reduce((s, r) => s + r.leads, 0)}>
      <div className="tp-chart-head">
        <label className="mkt-select">
          <span className="note">Rep</span>{" "}
          <select value={rep} onChange={(e) => setRep(e.target.value)}>
            <option value="">All reps</option>
            {reps.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <span className="note">{rangeLabel} · most leads first · the rep is the contact&apos;s assigned user in GHL, else the owner of its live opportunity; &quot;Unassigned&quot; when neither</span>
      </div>
      <div className="scroll">
        <table className="rep-table mkt-table mkt-repad-table">
          <thead>
            <tr>
              <th>Rep</th>
              <th>Ad</th>
              <th>Account</th>
              <th className="num">Leads</th>
              <th className="num" title="Army / Veteran / unknown">A / V / ?</th>
              <th className="num" title="Appointments booked for these leads">Appts</th>
              <th className="num" title="Appointments marked showed">Held</th>
              <th className="num">Lead → appt</th>
              <th className="num" title="Submissions to date by these leads">Subs</th>
              <th className="num">Lead → sub</th>
              <th className="num" title="Wons to date by these leads (a count)">Won</th>
              <th className="num" title="Leads whose live opportunity is lost">Lost</th>
              <th className="num">Lost rate</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={13} className="note">
                  No leads in this range.
                </td>
              </tr>
            ) : null}
            {shown.map((r) => (
              <tr key={`${r.repId ?? "-"}|${r.adId ?? "-"}`} data-mkt-repad-row={`${r.repId ?? "-"}|${r.adId ?? "-"}`} data-mkt-repad-row-leads={r.leads}>
                <td className="rep-name">
                  <b>{r.rep}</b>
                </td>
                <td className="note">{r.ad}</td>
                <td className="note">{r.account ?? "—"}</td>
                <td className="num">{n(r.leads)}</td>
                <td className="num note">
                  {n(r.army)} / {n(r.veteran)} / {n(r.unknown)}
                </td>
                <td className="num">{n(r.appointments)}</td>
                <td className="num">{n(r.held)}</td>
                <td className="num">{pct(r.appointments, r.leads)}</td>
                <td className="num">
                  <b>{n(r.submissions)}</b>
                </td>
                <td className="num">{pct(r.submissions, r.leads)}</td>
                <td className="num">{n(r.won)}</td>
                <td className="num">{n(r.lost)}</td>
                <td className="num">{pct(r.lost, r.leads)}</td>
              </tr>
            ))}
            {list.length ? (
              <tr className="rep-total">
                <td className="rep-name">
                  <b>{rep || "All reps"}</b>
                </td>
                <td colSpan={2}></td>
                <td className="num">{n(t.leads)}</td>
                <td className="num note">
                  {n(t.army)} / {n(t.veteran)} / {n(t.unknown)}
                </td>
                <td className="num">{n(t.appointments)}</td>
                <td className="num">{n(t.held)}</td>
                <td className="num">{pct(t.appointments, t.leads)}</td>
                <td className="num">
                  <b>{n(t.submissions)}</b>
                </td>
                <td className="num">{pct(t.submissions, t.leads)}</td>
                <td className="num">{n(t.won)}</td>
                <td className="num">{n(t.lost)}</td>
                <td className="num">{pct(t.lost, t.leads)}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {list.length > TOP ? (
        <div className="tbl-collapsible-bar">
          <span className="note">{expanded ? `All ${n(list.length)} rows shown` : `Top ${TOP} of ${n(list.length)} rows`}</span>
          <button type="button" className="kpi-details-btn" onClick={() => setExpanded((v) => !v)}>
            {expanded ? `Show top ${TOP}` : "Show all"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
