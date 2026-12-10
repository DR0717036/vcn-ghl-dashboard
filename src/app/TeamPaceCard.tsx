// "Team pace" (admin Submissions section, owner request 2026-12-09): the rep
// My pace card for the whole team. Month-to-date combined submissions
// against the team quota as the headline, the blue goal bar with the
// even-pace mark, four stat tiles (projected month-end, needed per working
// day, working days left, Army / Veteran split), one mini bar per rep, and
// the interactive comparison chart (TeamPaceChart.tsx: week over week,
// month over month, year over year). Server component apart from the chart.
// Figures: src/lib/teamPace.ts, all from the submission ledger.

import type { TeamPaceData } from "@/lib/teamPace";
import Notes from "./Notes";
import TeamPaceChart from "./TeamPaceChart";

const n = (v: number) => v.toLocaleString("en-US");
const PILL: Record<string, { cls: string; label: string }> = { good: { cls: "pill-ok", label: "On quota" }, warn: { cls: "pill-info", label: "Halfway or better" }, bad: { cls: "pill-bad", label: "Behind" }, neutral: { cls: "pill-neutral", label: "Early in the month" } };

export default function TeamPaceCard({ p }: { p: TeamPaceData }) {
  const unavailable = p.mtd === null;
  const mtd = p.mtd ?? 0;
  const pct = p.quotaPct === null ? null : Math.round(p.quotaPct * 100);
  const fill = p.quotaPct === null ? 0 : Math.min(1, p.quotaPct);
  const pill = PILL[p.quotaStatus] ?? PILL.neutral;
  const perDay = p.neededPerDay === null ? (p.quota > 0 && mtd >= p.quota ? "Quota met" : "—") : p.neededPerDay >= 20 ? n(Math.round(p.neededPerDay)) : p.neededPerDay.toFixed(1);
  const withQuota = p.reps.filter((r) => !r.manager);
  const managers = p.reps.filter((r) => r.manager);
  return (
    <div className="stat kpi kpi-title-xl reveal me-card team-pace" data-kpi="teamPace">
      <div className="kpi-head">
        <div className="label">Team pace</div>
        <div className="kpi-sub note">Combined submissions this month vs the team quota · {p.monthShort}</div>
      </div>
      <div className="me-hero">
        <div className="me-hero-main">
          {unavailable ? (
            <>
              <div className="stat-value unavailable" data-team-pace-mtd="">
                unavailable
              </div>
              {p.unavailableReason ? <div className="note kpi-reason">{p.unavailableReason}</div> : null}
            </>
          ) : (
            <>
              <div className="stat-value" data-team-pace-mtd={mtd} data-team-pace-quota={p.quota}>
                {n(mtd)} <span className="me-hero-of">of {n(p.quota)}</span>
              </div>
              <div className="note">
                month to date · team quota {n(p.quota)} ({withQuota.length} {withQuota.length === 1 ? "rep" : "reps"} with a quota
                {managers.length > 0 ? `; ${managers.map((r) => r.name).join(", ")} manager, no quota` : ""}) · Army {n(p.army)} · Veteran {n(p.veteran)}
                {p.others > 0 ? ` · ${n(p.others)} credited to users who are not reps` : ""}
              </div>
            </>
          )}
        </div>
        <div className="kpi-pill">
          <span className={`pill ${pill.cls}`}>{pill.label}</span>
        </div>
      </div>
      {!unavailable ? (
        <>
          <div className="me-goal me-goal-wide" title={pct === null ? undefined : `${pct}% of the team quota`}>
            <div className={`me-bar me-bar-tall ${p.quotaPct === null ? "me-bar-none" : "me-bar-accent"}`} role="img" aria-label={pct === null ? "No team quota" : `${pct}% of the team quota`}>
              <span style={{ width: `${Math.round(fill * 100)}%` }} />
              {p.expectedToday !== null && p.quota > 0 ? <i className="me-bar-mark" style={{ left: `${Math.min(100, Math.round((p.expectedToday / p.quota) * 100))}%` }} title={`Expected by today: ${n(Math.round(p.expectedToday))}`} aria-hidden="true" /> : null}
            </div>
            <div className="note me-goal-text">{p.quota > 0 ? `${pct}% of the team quota · expected by today ${p.expectedToday === null ? "—" : n(Math.round(p.expectedToday))} (the mark) · ${p.onPace ? "on pace" : "behind pace"}` : "No monthly quota is set for any rep on the roster."}</div>
          </div>
          <div className="stat-tiles">
            <div className="stat-tile">
              <div className="label">Projected month-end</div>
              <div className="stat-value">{p.projected === null ? "—" : n(p.projected)}</div>
              <div className="note stat-tile-caption">at the team&apos;s current rate per working day</div>
            </div>
            <div className="stat-tile">
              <div className="label">Needed per working day</div>
              <div className="stat-value">{perDay}</div>
              <div className="note stat-tile-caption">{p.quota > 0 && mtd < p.quota ? `${n(Math.max(0, p.quota - mtd))} to go` : p.quota > 0 ? "quota reached" : "no quota"}</div>
            </div>
            <div className="stat-tile">
              <div className="label">Working days left</div>
              <div className="stat-value">{n(p.workingDaysRemaining)}</div>
              <div className="note stat-tile-caption">
                {n(p.workingDaysElapsed)} of {n(p.workingDaysTotal)} done
              </div>
            </div>
            <div className="stat-tile">
              <div className="label">Army / Veteran</div>
              <div className="stat-value">
                {n(p.army)} <span className="me-hero-of">/</span> {n(p.veteran)}
              </div>
              <div className="note stat-tile-caption">CA 101 submitted / IAU App Submitted this month</div>
            </div>
          </div>
          <div className="tp-reps" role="list" aria-label="Month to date per rep">
            <div className="label kpi-notes-title">Per rep · month to date vs own quota</div>
            {p.reps.map((r) => {
              const rpct = r.pct === null ? null : Math.round(r.pct * 100);
              return (
                <div key={r.userId} className={`tp-rep${r.onPace ? "" : " is-behind"}`} role="listitem" data-team-rep={r.userId} data-team-rep-mtd={r.mtd} data-team-rep-quota={r.quota}>
                  <div className="tp-rep-name" title={r.quotaNote ?? undefined}>
                    {r.name}
                    {r.quotaNote && !r.manager ? <span className="plan-label">{r.quotaNote}</span> : null}
                  </div>
                  <div className={`me-bar ${r.pct === null ? "me-bar-none" : "me-bar-accent"}`} role="img" aria-label={rpct === null ? `${r.name}: no quota` : `${r.name}: ${rpct}% of quota`}>
                    <span style={{ width: `${Math.round(Math.min(1, r.pct ?? 0) * 100)}%` }} />
                    {r.expectedToday !== null && r.quota > 0 ? <i className="me-bar-mark" style={{ left: `${Math.min(100, Math.round((r.expectedToday / r.quota) * 100))}%` }} title={`Expected by today: ${n(Math.round(r.expectedToday))}`} aria-hidden="true" /> : null}
                  </div>
                  <div className="tp-rep-num">
                    <b>{n(r.mtd)}</b>
                    {r.quota > 0 ? ` / ${n(r.quota)}${rpct !== null ? ` · ${rpct}%` : ""}` : ""}
                    <span className={`tp-rep-pace ${r.quota > 0 ? (r.onPace ? "is-ok" : "is-behind") : "is-none"}`}>{r.quota > 0 ? (r.onPace ? "on pace" : "behind") : r.manager ? "no quota · manager" : "no quota"}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : null}
      <div className="me-weeks">
        <div className="me-weeks-head">
          <div className="label kpi-notes-title">Combined submissions per period · Army / Veteran split</div>
        </div>
        <TeamPaceChart views={p.views} />
      </div>
      <details className="kpi-details">
        <summary>How this is counted</summary>
        <div className="kpi-details-body">
          <Notes notes={p.notes} />
        </div>
      </details>
    </div>
  );
}
