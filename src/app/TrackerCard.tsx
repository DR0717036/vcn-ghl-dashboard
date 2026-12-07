// Tracker vs dashboard (admin Rep Performance section, owner request
// 2026-11-30): per rep, how many logged submissions on the team's Google
// Sheets tracker match the dashboard's submission ledger for this month and
// last month, how many are logged but not counted, and how many are counted
// but not logged, with a drilldown of the unmatched rows and their likely
// reason. Reads the last stored check; the sheet is reference only and
// never changes a dashboard number. Server component.

import type { TrackerCheckRow, TrackerReport } from "@/lib/tracker/run";
import type { RepCompare } from "@/lib/tracker/types";
import { fmtDateTime } from "@/lib/dates";
import Notes from "./Notes";
import TrackerDrill from "./TrackerDrill";

const n = (v: number) => v.toLocaleString("en-US");

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", year: "numeric" });
}

function Counts({ c }: { c: { matched: number; sheetOnly: number; dashboardOnly: number } | undefined }) {
  if (!c) return <td className="num tracker-counts">—</td>;
  return (
    <td className="num tracker-counts" title={`${n(c.matched)} matched · ${n(c.sheetOnly)} logged but not counted · ${n(c.dashboardOnly)} counted but not logged`}>
      <span className="tracker-ok">{n(c.matched)}</span>
      <span className="tracker-sep">/</span>
      <span className={c.sheetOnly ? "tracker-warn" : "tracker-zero"}>{n(c.sheetOnly)}</span>
      <span className="tracker-sep">/</span>
      <span className={c.dashboardOnly ? "tracker-warn" : "tracker-zero"}>{n(c.dashboardOnly)}</span>
    </td>
  );
}

export default function TrackerCard({ latest }: { latest: { row: TrackerCheckRow; report: TrackerReport | null } | null }) {
  const r = latest?.report ?? null;
  const months = r?.monthKeys ?? [];
  const cur = months[months.length - 1];
  const prev = months.length > 1 ? months[0] : undefined;
  const sum = (rep: RepCompare) => ({ sheetOnly: rep.mismatches.filter((m) => m.side === "sheet_only").length, dashboardOnly: rep.mismatches.filter((m) => m.side === "dashboard_only").length });
  const notes = [
    "Source — the team's Google Sheets enrollment tracker, published to the web and read as CSV after every automatic sync (config/tracker-sheets.json names the tabs). One tab per rep; a row is a logged submission when First Name, Last Name and Submission Date are filled and its Pipeline Stage is not No Submission or Lost (notLoggedStages in the config).",
    `Match — a logged row and a counted submission (the same ledger behind the Program Submissions table) are the same when the phone or the email agree, or the names agree (exact, same last name and first initial, or a small spelling difference), and the dates are at most ${r?.tolerance ?? 3} days apart. Each side is used once.`,
    "Logged, not counted — on the sheet, not in the dashboard for the compared months, with the likely reason worked out from the cache: wrong GHL stage, missing fy27 tag, different owner at the event, date off, logged twice, no stage-entry event on record, no opportunity, or not found in GHL.",
    "Counted, not logged — in the dashboard, not on the rep's tab: not logged, logged on another rep's tab, counted twice by the dashboard (a second semester or program for the same person, or two GHL contact records), or logged with a date too far away.",
    "Reference only — the sheet never changes a dashboard number; every count on this page still comes from the submission ledger. Nothing is written to the sheet or to GHL.",
    "Alert — once a day at 7:00 PM New York an email lists the mismatches found since the last email; it is skipped when there is nothing new. The log is under Settings › Mapping.",
  ];
  return (
    <div className="stat kpi reveal" data-kpi="tracker">
      <div className="kpi-head">
        <div className="label">Tracker vs dashboard</div>
        <div className="kpi-sub note">
          Google Sheets enrollment tracker vs the submission ledger · {months.length ? months.map(monthLabel).join(" and ") : "current and previous month"} · reference only
          {latest ? ` · checked ${fmtDateTime(latest.row.started_at)}` : ""}
        </div>
      </div>
      {!latest ? (
        <p className="note">No check has run yet. It runs after every automatic sync (within 15 minutes of the server starting).</p>
      ) : r?.error ? (
        <div className="callout callout-warn">
          <b>The last check could not read the sheet.</b> {r.error} The previous results are not shown; the next sync tries again.
        </div>
      ) : r ? (
        <>
          {r.unmappedTabs.length > 0 ? (
            <div className="callout callout-warn">
              <b>Tabs that need a decision:</b> {r.unmappedTabs.map((t) => `"${t.name}"`).join(", ")} — not mapped to a rep and not on the ignore list in config/tracker-sheets.json, so not compared.
            </div>
          ) : null}
          {r.missingTabs.length > 0 ? (
            <div className="callout callout-warn">
              <b>Mapped tabs the sheet no longer has:</b> {r.missingTabs.join(", ")}. Was a tab renamed?
            </div>
          ) : null}
          <table className="stat-breakdown rep-table tracker-table">
            <thead>
              <tr>
                <th>Rep</th>
                <th>Tab</th>
                <th className="num">{cur ? monthLabel(cur) : "This month"}</th>
                {prev ? <th className="num">{monthLabel(prev)}</th> : null}
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {r.reps.map((rep) => {
                const s = sum(rep);
                const open = s.sheetOnly + s.dashboardOnly;
                return (
                  <tr key={rep.userId}>
                    <td>{rep.repName}</td>
                    <td className="note">{rep.tab}</td>
                    <Counts c={cur ? rep.months[cur] : undefined} />
                    {prev ? <Counts c={rep.months[prev]} /> : null}
                    <td>
                      {rep.error ? (
                        <span className="pill pill-bad" title={rep.error}>
                          tab not read
                        </span>
                      ) : open === 0 ? (
                        <span className="pill pill-ok">all match</span>
                      ) : (
                        <span className="pill pill-warn">
                          {n(open)} to review
                        </span>
                      )}
                    </td>
                    <td className="tracker-actions">
                      <TrackerDrill rep={rep} months={months} />
                    </td>
                  </tr>
                );
              })}
              <tr className="rep-total">
                <td>Team</td>
                <td></td>
                <Counts c={cur ? r.reps.reduce((t, rep) => ({ matched: t.matched + (rep.months[cur]?.matched ?? 0), sheetOnly: t.sheetOnly + (rep.months[cur]?.sheetOnly ?? 0), dashboardOnly: t.dashboardOnly + (rep.months[cur]?.dashboardOnly ?? 0) }), { matched: 0, sheetOnly: 0, dashboardOnly: 0 }) : undefined} />
                {prev ? <Counts c={r.reps.reduce((t, rep) => ({ matched: t.matched + (rep.months[prev]?.matched ?? 0), sheetOnly: t.sheetOnly + (rep.months[prev]?.sheetOnly ?? 0), dashboardOnly: t.dashboardOnly + (rep.months[prev]?.dashboardOnly ?? 0) }), { matched: 0, sheetOnly: 0, dashboardOnly: 0 })} /> : null}
                <td>{r.allMatch ? <span className="pill pill-ok">all match</span> : <span className="pill pill-warn">{n(r.totals.sheetOnly + r.totals.dashboardOnly)} to review</span>}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
          <p className="note tracker-legend">
            Each month reads <span className="tracker-ok">matched</span> / <span className="tracker-warn">logged but not counted</span> / <span className="tracker-warn">counted but not logged</span>. Click a rep&apos;s Details for every unmatched row and its likely reason.
          </p>
        </>
      ) : (
        <p className="note">The last check left no readable report.</p>
      )}
      <details className="kpi-details">
        <summary>How this is counted</summary>
        <div className="kpi-details-body">
          <Notes notes={notes} />
        </div>
      </details>
    </div>
  );
}
