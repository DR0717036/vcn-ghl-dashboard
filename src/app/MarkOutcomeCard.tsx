// Admin "Mark the outcome" card (owner request 2026-11-30): every host's
// unmarked past appointments from the last 30 days, the same list and
// grouping as the rep card plus a Host column. Server component; the list
// itself is the shared client piece. Fixed window, not the date range.

import { MARK_LOOKBACK_DAYS, type ApptListRow } from "@/lib/markOutcome";
import ApptList from "./ApptList";
import Notes from "./Notes";

const n = (v: number) => v.toLocaleString("en-US");

export default function MarkOutcomeCard({ rows }: { rows: ApptListRow[] }) {
  const needs = rows.filter((r) => !r.superseded).length;
  const superseded = rows.length - needs;
  return (
    <div className="stat kpi reveal" data-kpi="apptMark">
      <div className="kpi-head">
        <div className="label">Mark the outcome</div>
        <div className="kpi-sub note">Past appointments still open, every host · last {MARK_LOOKBACK_DAYS} days, oldest first · fixed window, not the date range</div>
      </div>
      <div className="kpi-value-row">
        <div className="kpi-value">
          <div className="stat-value">{n(rows.length)}</div>
        </div>
        <div className="kpi-pill">
          {rows.length === 0 ? <span className="pill pill-ok">All marked</span> : needs > 0 ? <span className="pill pill-warn">{n(needs)} need marking</span> : <span className="pill pill-neutral">All probably superseded</span>}
        </div>
      </div>
      <ApptList rows={rows} mode="past" showHost />
      <Notes
        notes={[
          `Appointments whose start time has passed in the last ${MARK_LOOKBACK_DAYS} days and whose calendar status is still open (not Showed / No-show / Cancelled / Invalid), one row per appointment, oldest first, by the host (the assigned user). The same rows feed each rep's own Mark the outcome card.`,
          `Probably superseded${superseded > 0 ? ` (${n(superseded)})` : ""} — the same contact has a later appointment that is already marked, so this one was most likely replaced when the contact rebooked; it still needs closing in GHL so the show rate and the unmarked count are right. A later appointment that is itself still open is noted on the row but does not move it.`,
          "Showed is the only status that counts as completed. Links open the contact in GHL; nothing here changes GHL.",
        ]}
      />
    </div>
  );
}
