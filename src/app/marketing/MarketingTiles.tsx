// The Marketing page's overview tiles: one KpiShell per figure (same anatomy
// as the scorecard cards), the change against the prior period, and the
// per-campaign breakdown in Details. Costs flip the change color: lower is
// better. Server component; the drilldown button is a client island.

import type { ReactNode } from "react";
import { n, usd, type Tile } from "@/lib/marketing/data";
import { DrilldownButton, LEAD_COLUMNS, APPT_COLUMNS, WON_ROW_COLUMNS, type DrilldownSpec } from "../Drilldown";
import KpiShell from "../KpiShell";

const SUB_COLUMNS = ["name", "stageReached", "reachedOn", "assignedUser", "pipeline", "source", "tags"] as const;

export function fmtTile(format: Tile["format"], v: number | null): string {
  if (v === null) return "unavailable";
  if (format === "usd") return usd(v);
  if (format === "ratio") return `${v.toFixed(2)}×`;
  if (format === "pct") return `${Math.round(v)}%`;
  return n(v);
}

function Change({ t }: { t: Tile }) {
  if (t.value === null || t.prev === null) return <span className="kpi-muted">Comparison unavailable{t.prev === null && t.value !== null ? " (no prior-period figure)" : ""}</span>;
  const diff = t.value - t.prev;
  const good = t.lowerIsBetter ? diff < 0 : diff > 0;
  const bad = t.lowerIsBetter ? diff > 0 : diff < 0;
  const cls = good ? "delta-up" : bad ? "delta-down" : "delta-flat";
  const sign = diff > 0 ? "+" : diff < 0 ? "−" : "±";
  const pctText = t.prev !== 0 ? ` (${sign}${Math.abs(Math.round((diff / t.prev) * 100))}%)` : "";
  const abs = t.format === "usd" ? usd(Math.abs(diff)) : t.format === "ratio" ? `${Math.abs(diff).toFixed(2)}×` : n(Math.abs(diff));
  return (
    <span className={cls} title={`Prior period: ${fmtTile(t.format, t.prev)}`}>
      {sign}
      {abs}
      {pctText} vs prior period
    </span>
  );
}

function spec(t: Tile, rangeQuery: string, rangeLabel: string): DrilldownSpec | null {
  if (!t.drill) return null;
  const which = t.drill.which;
  const columns = which === "leads" ? LEAD_COLUMNS : which === "appts" ? APPT_COLUMNS : which === "won" ? WON_ROW_COLUMNS : [...SUB_COLUMNS];
  const expected = which === "leads" ? (t.second?.value ?? null) : which === "appts" || which === "subs" || which === "won" ? Number(t.breakdown.reduce((s, b) => s + (Number(b.value.split(" ")[0].replace(/,/g, "")) || 0), 0)) : null;
  return {
    query: `kind=meta&which=${which}&group=${t.drill.group}&${rangeQuery}`,
    title: `${t.title} · ${rangeLabel}`,
    subtitle: "Contacts attributed to a mapped campaign by tag or source; the count matches the figure on the tile.",
    expected,
    columns,
    defaultSort: which === "leads" ? "createdOn" : which === "appts" ? "bookedOn" : which === "won" ? "wonOn" : "reachedOn",
    csvName: `marketing-${which}`,
    notes: t.notes,
  };
}

export default function MarketingTiles({ tiles, rangeQuery, rangeLabel }: { tiles: Tile[]; rangeQuery: string; rangeLabel: string }) {
  const rows: Tile[][] = [tiles.slice(0, 4), tiles.slice(4, 8)];
  return (
    <>
      {rows.map((row, i) => (
        <div key={i} className="kpi-row cols-4">
          {row.map((t) => {
            const unavailable = t.value === null;
            const s = spec(t, rangeQuery, rangeLabel);
            const value: ReactNode = t.second ? (
              <div className="stat-pair">
                <div>
                  <div className={`stat-value${unavailable ? " unavailable" : ""}`} data-mkt-value={t.value ?? ""}>
                    {fmtTile(t.format, t.value)}
                  </div>
                  <div className="note">Meta</div>
                </div>
                <div>
                  <div className={`stat-value${t.second.value === null ? " unavailable" : ""}`} data-mkt-second={t.second.value ?? ""}>
                    {fmtTile(t.format, t.second.value)}
                  </div>
                  <div className="note">{t.second.label}</div>
                </div>
              </div>
            ) : (
              <>
                <div className={`stat-value${unavailable ? " unavailable" : ""}`} data-mkt-value={t.value ?? ""}>
                  {fmtTile(t.format, t.value)}
                </div>
                {unavailable && t.unavailableReason ? <div className="note kpi-reason">{t.unavailableReason}</div> : null}
              </>
            );
            return (
              <KpiShell
                key={t.key}
                id={`mkt-${t.key}`}
                title={t.title}
                subtitle={t.subtitle}
                value={value}
                pill={<span className="pill pill-neutral">{t.lowerIsBetter ? "lower is better" : "no goal"}</span>}
                goalLine={
                  t.second ? (
                    <span>
                      {t.value !== null && t.second.value !== null ? (
                        t.value >= t.second.value ? (
                          <>
                            <b>{n(t.value - t.second.value)}</b> more leads counted by Meta than created in GHL
                          </>
                        ) : (
                          <>
                            <b>{n(t.second.value - t.value)}</b> more contacts created in GHL than Meta counted as leads (other channels included)
                          </>
                        )
                      ) : (
                        <span className="kpi-muted">Comparison unavailable</span>
                      )}
                    </span>
                  ) : (
                    <span className="kpi-muted">{t.breakdown[0] ? `${t.breakdown[0].label}: ${t.breakdown[0].value}` : " "}</span>
                  )
                }
                deltaLine={<Change t={t} />}
                breakdown={t.breakdown}
                notes={t.notes}
                footer={s ? <DrilldownButton spec={s} label="View contacts" /> : undefined}
              />
            );
          })}
        </div>
      ))}
    </>
  );
}
