"use client";

// Drilldown for one rep's row of the Tracker vs dashboard card: every
// unmatched row (logged but not counted; counted but not logged) with its
// likely reason, plus the matched pairs. The rows come with the page (the
// stored check), so opening it makes no request.

import { useMemo, useState } from "react";
import { REASON_LABELS, type MismatchRow, type RepCompare } from "@/lib/tracker/types";
import { ModalShell } from "./Drilldown";

const n = (v: number) => v.toLocaleString("en-US");
const fmtKey = (d: string | null) => (d ? new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }) : "—");
const monthLabel = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", year: "numeric" });
};

function Rows({ rows, side }: { rows: MismatchRow[]; side: MismatchRow["side"] }) {
  const part = rows.filter((r) => r.side === side);
  const title = side === "sheet_only" ? "Logged on the sheet, not counted by the dashboard" : "Counted by the dashboard, not logged on the sheet";
  const where = side === "sheet_only" ? "On the sheet" : "In GHL now";
  return (
    <section className="tracker-drill-part">
      <h3>
        {title} <span className="note">· {n(part.length)}</span>
      </h3>
      {part.length === 0 ? (
        <p className="note">None.</p>
      ) : (
        <table className="stat-breakdown rep-table tracker-drill-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Date</th>
              <th>Program</th>
              <th>{where}</th>
              <th>Likely reason</th>
            </tr>
          </thead>
          <tbody>
            {part.map((r) => (
              <tr key={r.key}>
                <td className="tracker-name">
                  {r.ghlUrl ? (
                    <a href={r.ghlUrl} target="_blank" rel="noreferrer" title="Open the contact in GHL">
                      {r.name}
                    </a>
                  ) : (
                    r.name
                  )}
                </td>
                <td className="tracker-date">{fmtKey(r.day)}</td>
                <td>{r.program}</td>
                <td className="note">{r.detail}</td>
                <td className="tracker-reason">
                  <b>{REASON_LABELS[r.reasonKind]}.</b> {r.reason}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function TrackerDrill({ rep, months }: { rep: RepCompare; months: string[] }) {
  const [open, setOpen] = useState(false);
  const total = rep.mismatches.length;
  const reasonCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rep.mismatches) m.set(REASON_LABELS[r.reasonKind], (m.get(REASON_LABELS[r.reasonKind]) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rep]);
  return (
    <>
      <button type="button" className="inv-btn-mini tracker-details-btn" onClick={() => setOpen(true)} aria-label={`Tracker details for ${rep.repName}`}>
        Details
      </button>
      {open ? (
        <ModalShell title={`Tracker vs dashboard · ${rep.repName}`} onClose={() => setOpen(false)} className="tracker-modal">
          <div className="modal-head">
            <div className="label">Tracker vs dashboard · {rep.repName}</div>
            <div className="note">
              Tab &quot;{rep.tab}&quot; · {months.map(monthLabel).join(" and ")} · {n(rep.sheetRows)} logged on the sheet · {n(rep.dashboardRows)} counted by the dashboard · {n(rep.matched.length)} matched · {n(total)} to review
              {rep.unreadableDates ? ` · ${n(rep.unreadableDates)} with an unreadable date` : ""}
            </div>
            {rep.error ? <div className="callout callout-warn">{rep.error}</div> : null}
            {reasonCounts.length > 0 ? (
              <div className="tracker-chips">
                {reasonCounts.map(([label, count]) => (
                  <span key={label} className="pill pill-neutral">
                    {label} · {n(count)}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          <div className="modal-body">
            <Rows rows={rep.mismatches} side="sheet_only" />
            <Rows rows={rep.mismatches} side="dashboard_only" />
            <details className="kpi-details">
              <summary>Matched ({n(rep.matched.length)})</summary>
              <div className="kpi-details-body">
                {rep.matched.length === 0 ? (
                  <p className="note">No matched pair in these months.</p>
                ) : (
                  <table className="stat-breakdown rep-table tracker-drill-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Sheet date</th>
                        <th>Dashboard date</th>
                        <th>Program</th>
                        <th>Matched by</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rep.matched.map((m, i) => (
                        <tr key={`${m.name}-${i}`}>
                          <td>{m.name}</td>
                          <td className="tracker-date">{fmtKey(m.sheetDay)}</td>
                          <td className="tracker-date">{fmtKey(m.dashboardDay)}</td>
                          <td>{m.program}</td>
                          <td className="note">{m.matchedBy}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </details>
            <p className="note">The sheet is reference only: nothing here changes a dashboard number, and nothing is written to the sheet or to GHL.</p>
          </div>
        </ModalShell>
      ) : null}
    </>
  );
}
