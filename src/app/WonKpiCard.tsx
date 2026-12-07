// Admin "Enrolled / Won" card in the Submissions section (owner request
// 2026-12-07): the same anatomy as the milestone KPI cards next to it (won
// count and Opportunity Value side by side, change vs the prior period, the
// goal pill when config/goals.json sets one, a per-bucket line chart with
// wons on the left axis and Opportunity Value on the right) and the same
// drilldown modal, listing the won opportunities with the owner at the won
// event. The numbers come from src/lib/wonCards.ts, the Won Opportunities
// section's list filtered to the program (and semester).

import type { ReactNode } from "react";
import { chartSeries } from "@/lib/design";
import { fmtUsd } from "@/lib/milestones";
import type { WonCardResult } from "@/lib/wonCards";
import type { ColumnKey } from "./Drilldown";
import type { LineSeries } from "./charts/LineChart";
import LineChart from "./charts/LineChart";
import { MilestoneDrilldown } from "./Drilldown";
import { GoalPill, GoalText } from "./GoalLine";
import KpiShell from "./KpiShell";

const n = (v: number) => v.toLocaleString("en-US");
const WON_CARD_COLUMNS: ColumnKey[] = ["name", "assignedUser", "pipeline", "stage", "value", "wonOn", "campaigns"];

function signed(diff: number, prev: number, f: (v: number) => string): string {
  const sign = diff > 0 ? "+" : diff < 0 ? "−" : "±";
  const pct = prev === 0 ? (diff === 0 ? "0%" : "New") : `${diff >= 0 ? "+" : "−"}${Math.abs(Math.round((diff / prev) * 100))}%`;
  return `${sign}${f(Math.abs(diff))} (${pct})`;
}

/** "+2 wons (New) · +$4,000 value vs prior" on one line, colored by the count change. */
function WonDelta({ w }: { w: WonCardResult }) {
  if (w.prev === null) return <span className="kpi-muted">Comparison unavailable</span>;
  const diff = w.count - w.prev;
  const cls = diff > 0 ? "delta-up" : diff < 0 ? "delta-down" : "delta-flat";
  const value = w.prevValue === null ? "" : ` · ${signed(w.value - w.prevValue, w.prevValue, fmtUsd)} value`;
  const star = w.prevUnavailableReason ? "*" : "";
  return (
    <span className={cls} title={`Previous period: ${n(w.prev)} wons, ${fmtUsd(w.prevValue ?? 0)} Opportunity Value.${w.prevUnavailableReason ? ` ${w.prevUnavailableReason}` : ""}`}>
      {signed(diff, w.prev, n)} wons{value} vs prior{star}
    </span>
  );
}

export default function WonKpiCard({ w, rangeQuery, rangeLabel, headRight, className = "" }: { w: WonCardResult; rangeQuery: string; rangeLabel: string; headRight?: ReactNode; className?: string }) {
  const per = w.series.grouping === "hourly" ? "per hour" : w.series.grouping === "daily" ? "per day" : "per week";
  const chart: LineSeries[] = [
    { label: `Wons ${per}`, color: chartSeries[0], points: w.series.points.map((p) => ({ label: p.label, value: p.count })), axis: "left", format: "count" },
    { label: `Opportunity Value ${per}`, color: chartSeries[3], points: w.series.points.map((p) => ({ label: p.label, value: p.value ?? 0 })), axis: "right", format: "usd" },
  ];
  const headline = (
    <div className="stat-pair">
      <div>
        <div className="stat-value" data-won-count={w.count}>
          {n(w.count)}
        </div>
        <div className="note">Won</div>
      </div>
      <div>
        <div className="stat-value" data-won-value={Math.round(w.value)}>
          {fmtUsd(w.value)}
        </div>
        <div className="note">Opportunity Value{w.valueMissing > 0 ? ` (${n(w.valueMissing)} missing)` : ""}</div>
      </div>
    </div>
  );
  const pill = <GoalPill goal={w.goal} value={w.count} />;
  const facts = [
    { label: "Distinct contacts behind the wons", value: n(w.contacts) },
    ...w.reps.map((r) => ({ label: `${r.name}${r.onRoster ? "" : r.userId ? " (not on the rep roster)" : ""}`, value: `${n(r.count)} · ${fmtUsd(r.value)}`, title: "Opportunity owner at the won event; the same count as that rep's own Enrolled / Won card." })),
  ];

  return (
    <MilestoneDrilldown
      spec={{
        query: `${w.drillQuery}&${rangeQuery}`,
        title: w.title,
        subtitle: `${w.subtitle} · ${rangeLabel}`,
        header: (
          <div className="kpi-value-row modal-value-row">
            <div className="kpi-value">{headline}</div>
            <div className="kpi-pill">{pill}</div>
          </div>
        ),
        expected: w.count,
        facts,
        chart: { series: chart, leftLabel: "Wons", rightLabel: "Opp. Value" },
        columns: WON_CARD_COLUMNS,
        defaultSort: "wonOn",
        notes: w.notes,
        csvName: `${w.title} ${rangeLabel}`,
      }}
    >
      <KpiShell
        id={w.key}
        className={`kpi-clickable kpi-tall ${className}`.trim()}
        title={w.title}
        subtitle={w.subtitle}
        headRight={headRight}
        value={headline}
        pill={pill}
        goalLine={<GoalText goal={w.goal} value={w.count} />}
        badges={w.partialHistory ? <span className="pill pill-warn">partial history</span> : null}
        deltaLine={<WonDelta w={w} />}
        chart={<LineChart height={260} leftLabel="Wons" rightLabel="Opp. Value" series={chart} />}
        footer={
          <button type="button" className="kpi-details-btn">
            Details
          </button>
        }
      />
    </MilestoneDrilldown>
  );
}
