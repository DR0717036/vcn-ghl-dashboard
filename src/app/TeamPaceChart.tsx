"use client";

// The Team pace comparison chart (owner request 2026-12-09): a toggle
// between Week over week, Month over month and Year over year; each bar is
// one period's combined submissions stacked Army (CA 101, bottom) / Veteran
// (IAU App, top) with the total above, a smooth curve across the bar tops
// (time series only), one straight dashed yellow goal line at the team's
// current goal (the goal of the period in progress, drawn across the whole
// chart; each bar's tooltip still gives the goal that period was judged by),
// a change pill against the comparable prior period, a hover
// tooltip, and a click-through to the drilldown listing that period's
// submissions with the credited rep. Same look as the rep weekly chart
// (src/app/me/WeekChart.tsx), same modal as every admin drilldown.

import { useState } from "react";
import { programColors } from "@/lib/design";
import type { PaceChange, PacePeriod, PaceView } from "@/lib/teamPace";
import { smoothPath } from "./charts/smooth";
import { DrilldownModal, type ColumnKey, type DrilldownSpec } from "./Drilldown";

const n = (v: number) => v.toLocaleString("en-US");

/** Team drilldown columns: who, which rep, which stage, when, and the contact's details. */
export const TEAM_SUBMISSION_COLUMNS: ColumnKey[] = ["name", "assignedUser", "stageReached", "reachedOn", "pipeline", "source", "email", "phone"];

const W = 1200;
const H = 260;
const PAD = { l: 12, r: 12, t: 44, b: 50 };
const GAP = 2;
const BREAK = 0.7;

/** A bar segment with the top two corners rounded (r), square at the bottom. */
function topRounded(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

function ChangePill({ c }: { c: PaceChange }) {
  if (c.value === null || c.prev === null) {
    return (
      <span className="pill pill-neutral" title={c.reason}>
        {c.label}: comparison unavailable
      </span>
    );
  }
  const diff = c.value - c.prev;
  const pct = c.prev === 0 ? (diff === 0 ? "0%" : "new") : `${diff >= 0 ? "+" : "−"}${Math.abs(Math.round((diff / c.prev) * 100))}%`;
  const cls = diff > 0 ? "pill-ok" : diff < 0 ? "pill-bad" : "pill-neutral";
  const text = diff > 0 ? `▲ +${n(diff)} (${pct})` : diff < 0 ? `▼ ${n(diff)} (${pct})` : "same";
  return (
    <span className={`pill ${cls}`} title={`Now ${n(c.value)} · prior ${n(c.prev)}`}>
      {text} {c.label}
    </span>
  );
}

function specFor(p: PacePeriod): DrilldownSpec {
  const total = p.combined ?? 0;
  return {
    query: `kind=teamSubs&range=custom&from=${p.from}&to=${p.to}`,
    title: `Team submissions · ${p.label}`,
    subtitle: `Combined ${n(total)} · Army (CA 101 submitted) ${n(p.army)} · Veteran (IAU App Submitted, every semester) ${n(p.veteran)}${p.goal !== null ? ` · goal ${n(Math.round(p.goal))}` : ""}${p.current ? " · in progress" : ""}`,
    expected: p.combined,
    facts: p.byRep.map((r) => ({ label: r.name, value: n(r.count), title: "Submissions credited to this user in the period (the opportunity owner at the event)." })),
    columns: TEAM_SUBMISSION_COLUMNS,
    defaultSort: "reachedOn",
    notes: [
      "Rows — one contact reaching one stage: CA 101 submitted (Army CA) or IAU App Submitted for any semester (Veteran G.I. Bill); a contact that reached both appears twice, once per stage, which is how the combined count works.",
      "Credit — the opportunity owner at the time of the event; the facts above are the period's submissions per user, and add up to the bar.",
      ...(p.partial ? ["Partial — this period starts before milestone tracking began, so only contacts still sitting in the stage at the first sync are known for those days."] : []),
    ],
    csvName: `Team submissions ${p.label}`,
  };
}

export default function TeamPaceChart({ views }: { views: PaceView[] }) {
  const [viewKey, setViewKey] = useState<PaceView["key"]>(views[0]?.key ?? "wow");
  const [hot, setHot] = useState<number | null>(null);
  const [open, setOpen] = useState<PacePeriod | null>(null);
  const view = views.find((v) => v.key === viewKey) ?? views[0];
  if (!view) return null;
  const periods = view.periods;
  const units = periods.length + (view.breakAfter !== undefined ? BREAK : 0);
  const slot = (W - PAD.l - PAD.r) / Math.max(1, units);
  const barW = Math.min(72, slot * 0.58);
  const unitOf = (i: number) => i + (view.breakAfter !== undefined && i > view.breakAfter ? BREAK : 0);
  const cxOf = (i: number) => PAD.l + slot * (unitOf(i) + 0.5);
  // One straight goal line at the current goal (owner request 2026-12-10): the goal of the period in
  // progress, or of the latest period with a drawable goal when none is in progress. Earlier periods'
  // own goals stay in the tooltips and the drilldown, not on the line.
  const lineGoal = (p: PacePeriod | null | undefined): number | null => (p && p.goal !== null && !p.goalOffChart ? p.goal : null);
  const currentGoalIdx = (() => {
    const cur = periods.findIndex((p) => p.current && lineGoal(p) !== null);
    return cur >= 0 ? cur : periods.map((p) => lineGoal(p) !== null).lastIndexOf(true);
  })();
  const goalValue = currentGoalIdx >= 0 ? lineGoal(periods[currentGoalIdx]) : null;
  const max = Math.max(1, goalValue ?? 0, ...periods.map((p) => p.combined ?? 0));
  const base = H - PAD.b;
  const y = (v: number) => PAD.t + (base - PAD.t) * (1 - v / max);
  const avail = periods.map((p, i) => ({ p, i })).filter((x) => x.p.combined !== null);
  const trend = view.trend && avail.length > 1 ? smoothPath(avail.map(({ p, i }) => ({ x: cxOf(i), y: y(p.combined as number) }))) : "";
  // The goal label: a small dark tag just above the line at the right edge (text in the accent yellow),
  // drawn last so nothing runs through the text. If the rightmost bar's total would sit under the tag,
  // the tag moves up above that number so the number stays readable.
  const goalY = goalValue === null ? null : y(goalValue);
  const goalText = goalValue === null ? "" : `${view.goalLabel} ${n(Math.round(goalValue))}`;
  const TAG_H = 22;
  const tagW = goalText.length * 7.6 + 16;
  const tagX = W - PAD.r - tagW;
  const tagRect = (() => {
    if (goalY === null) return null;
    let bottom = goalY - 4;
    periods.forEach((p, i) => {
      if (p.combined === null) return;
      const cx = cxOf(i);
      if (cx + barW / 2 < tagX) return;
      const valueTop = y(p.combined) - 8 - 14; // the total above the bar: baseline minus the font size
      const valueBottom = y(p.combined) - 4;
      if (bottom > valueTop && bottom - TAG_H < valueBottom) bottom = valueTop - 2;
    });
    const top = Math.max(2, bottom - TAG_H);
    return { x: tagX, y: top, w: tagW, h: TAG_H };
  })();
  const hotP = hot === null ? null : periods[hot];
  const aria = `${view.title}: ${periods.map((p) => `${p.label}: ${p.combined === null ? "unavailable" : `${n(p.combined)} (Army ${n(p.army)}, Veteran ${n(p.veteran)})`}`).join("; ")}`;

  return (
    <div className="tp-chart">
      <div className="tp-chart-head">
        <div className="tp-toggle" role="tablist" aria-label="Comparison period">
          {views.map((v) => (
            <button key={v.key} type="button" role="tab" aria-selected={v.key === view.key} className={`seg-btn${v.key === view.key ? " active" : ""}`} onClick={() => {
              setViewKey(v.key);
              setHot(null);
            }}>
              {v.title}
            </button>
          ))}
        </div>
        <div className="tp-pills">
          {view.changes.map((c) => (
            <ChangePill key={c.label} c={c} />
          ))}
        </div>
      </div>
      <div className="tp-legend chart-legend" aria-hidden="true">
        <span>
          <i className="legend-swatch" style={{ background: programColors.army }} /> Army · CA 101 submitted
        </span>
        <span>
          <i className="legend-swatch" style={{ background: programColors.veteran }} /> Veteran · IAU App Submitted
        </span>
        <span>
          <i className="legend-swatch tp-swatch-goal" /> {view.goalLabel}
        </span>
      </div>
      <div className="me-weekchart-wrap">
        <svg className="me-weekchart tp-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={aria} onMouseLeave={() => setHot(null)}>
          <defs>
            <pattern id="tp-partial" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="transparent" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(255,255,255,0.35)" strokeWidth="2" />
            </pattern>
          </defs>
          <line x1={PAD.l} x2={W - PAD.r} y1={base} y2={base} className="me-weekchart-axis" />
          {goalY !== null ? <line x1={PAD.l} x2={W - PAD.r} y1={goalY} y2={goalY} className="tp-goal" data-team-goal-line={goalValue ?? undefined} /> : null}
          {periods.map((p, i) => {
            const cx = cxOf(i);
            const x = cx - barW / 2;
            const total = p.combined ?? 0;
            const na = p.combined === null;
            const armyTop = y(p.army);
            const top = y(total);
            const armyH = Math.max(p.army > 0 ? 2 : 0, base - armyTop);
            const vetBottom = p.army > 0 ? armyTop - GAP : base;
            const vetH = Math.max(p.veteran > 0 ? 2 : 0, vetBottom - top - (p.army > 0 ? 0 : 0));
            const cls = `tp-bar me-weekbar${na ? " is-na" : ""}${p.partial ? " is-partial" : ""}${p.current ? " is-current" : ""}${hot === i ? " is-hot" : ""}`;
            return (
              <g
                key={p.key}
                className={cls}
                role={na ? undefined : "button"}
                tabIndex={na ? -1 : 0}
                aria-label={na ? `${p.label}: unavailable` : `${p.label}: ${n(total)} submissions (Army ${n(p.army)}, Veteran ${n(p.veteran)}). Open the list.`}
                onMouseEnter={() => setHot(i)}
                onFocus={() => setHot(i)}
                onClick={() => {
                  if (!na) setOpen(p);
                }}
                onKeyDown={(e) => {
                  if (!na && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    setOpen(p);
                  }
                }}
              >
                <rect className="me-weekbar-hit" x={cx - slot / 2} y={PAD.t - 12} width={slot} height={base - PAD.t + 12} />
                {na ? (
                  <rect className="tp-na" x={x} y={base - 26} width={barW} height={26} rx={4} />
                ) : (
                  <>
                    {p.army > 0 ? (
                      p.veteran > 0 ? (
                        <rect className="tp-seg" x={x} y={base - armyH} width={barW} height={armyH} fill={programColors.army} />
                      ) : (
                        <path className="tp-seg" d={topRounded(x, base - armyH, barW, armyH, 4)} fill={programColors.army} />
                      )
                    ) : null}
                    {p.veteran > 0 ? <path className="tp-seg" d={topRounded(x, vetBottom - vetH, barW, vetH, 4)} fill={programColors.veteran} /> : null}
                    {p.partial ? <rect x={x} y={Math.min(top, base - 2)} width={barW} height={Math.max(2, base - top)} fill="url(#tp-partial)" pointerEvents="none" /> : null}
                    {p.army === 0 && p.veteran === 0 ? <rect className="tp-seg tp-zero" x={x} y={base - 2} width={barW} height={2} /> : null}
                  </>
                )}
                <text x={cx} y={(na ? base - 26 : top) - 8} textAnchor="middle" className="me-weekchart-value">
                  {na ? "n/a" : n(total)}
                </text>
                <text x={cx} y={base + 20} textAnchor="middle" className="me-weekchart-label">
                  {p.short}
                </text>
                {p.current ? (
                  <text x={cx} y={base + 36} textAnchor="middle" className="me-weekchart-label me-weekchart-now">
                    {view.key === "wow" ? "this week" : view.key === "mom" ? "this month" : "to date"}
                  </text>
                ) : p.partial ? (
                  <text x={cx} y={base + 36} textAnchor="middle" className="me-weekchart-label tp-partial-label">
                    partial
                  </text>
                ) : null}
              </g>
            );
          })}
          {trend ? <path d={trend} className="me-weekchart-trend" /> : null}
          {view.trend ? avail.map(({ p, i }) => <circle key={`dot-${p.key}`} cx={cxOf(i)} cy={y(p.combined as number)} r={4} className="me-weekchart-dot" />) : null}
          {tagRect ? (
            <g className="tp-goal-tag" aria-hidden="true">
              <rect x={tagRect.x} y={tagRect.y} width={tagRect.w} height={tagRect.h} rx={5} className="tp-goal-tag-bg" />
              <text x={W - PAD.r - 8} y={tagRect.y + TAG_H - 7} textAnchor="end" className="tp-goal-label">
                {goalText}
              </text>
            </g>
          ) : null}
        </svg>
        {hotP && hot !== null ? (
          <div className="me-weektip" style={{ left: `${(cxOf(hot) / W) * 100}%`, top: `${(y(hotP.combined ?? 0) / H) * 100}%` }} role="tooltip">
            <b>{hotP.label}</b>
            {hotP.combined === null ? (
              <span>{hotP.unavailableReason ?? "unavailable"}</span>
            ) : (
              <>
                <span>
                  {n(hotP.combined)} combined · Army {n(hotP.army)} · Veteran {n(hotP.veteran)}
                </span>
                <span>
                  {hotP.goal !== null ? `${hotP.goalOffChart ? "summed monthly quota for the period" : "goal"} ${n(Math.round(hotP.goal))}` : "no goal"}
                  {hotP.partial ? " · partial history" : ""}
                  {hotP.current ? " · in progress" : ""}
                </span>
                <span>click for the list</span>
              </>
            )}
          </div>
        ) : null}
      </div>
      {open ? <DrilldownModal spec={specFor(open)} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
