// The per-account cards and the All accounts card (owner request 2026-12-16;
// docs/DECISIONS.md #108): spend, leads, submissions, won, lost, cost per
// submission, cost per won, revenue and ROAS, each as Army / Veteran / Total
// (the unattributed share beside spend), with the change against the prior
// period under every figure. Server component. Won is a count; revenue is
// won x the enrollment value in config/marketing-business.json, never GHL's
// Opportunity Value.

import type { ReactNode } from "react";
import { n, usd } from "@/lib/marketing/format";
import type { AccountCard, SplitCards as SplitCardsData } from "@/lib/marketing/outcomes";
import type { SideFigures, SideMetrics } from "@/lib/marketing/split";
import KpiShell from "../KpiShell";

type Fmt = "usd" | "count" | "ratio";
const fmt = (f: Fmt, v: number | null): string => (v === null ? "—" : f === "usd" ? usd(v) : f === "ratio" ? `${v.toFixed(2)}×` : n(v));
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");

/** Change against the prior period, small, colored by whether it is an improvement. */
export function SplitDelta({ value, prev, format, lowerIsBetter = false }: { value: number | null; prev: number | null; format: Fmt; lowerIsBetter?: boolean }) {
  if (value === null || prev === null) return <span className="mkt-delta kpi-muted">{prev === null && value !== null ? "new" : "—"}</span>;
  const diff = value - prev;
  if (Math.abs(diff) < (format === "ratio" ? 0.005 : format === "usd" ? 0.5 : 0.5)) return <span className="mkt-delta delta-flat">± 0</span>;
  const good = lowerIsBetter ? diff < 0 : diff > 0;
  const sign = diff > 0 ? "+" : "−";
  const abs = Math.abs(diff);
  const text = format === "usd" ? usd(abs) : format === "ratio" ? `${abs.toFixed(2)}×` : n(abs);
  const p = prev !== 0 ? ` (${Math.round((abs / Math.abs(prev)) * 100)}%)` : "";
  return (
    <span className={`mkt-delta ${good ? "delta-up" : "delta-down"}`} title={`Prior period: ${fmt(format, prev)}`}>
      {sign}
      {text}
      {p}
    </span>
  );
}

interface Row {
  label: string;
  format: Fmt;
  lowerIsBetter?: boolean;
  /** Per side: value and prior value; "unattributed" only for the figures that have one. */
  army: [number | null, number | null];
  veteran: [number | null, number | null];
  unattributed?: [number | null, number | null];
  total: [number | null, number | null];
  hook: string;
}

function rows(c: AccountCard): Row[] {
  const f = (k: keyof SideFigures, fm: Fmt, withUnattributed = true, lowerIsBetter = false): Row => ({
    label: k === "spend" ? "Spend" : k === "leads" ? "Leads" : k === "submissions" ? "Submissions" : k === "won" ? "Won" : k === "lost" ? "Lost" : "Revenue",
    format: fm,
    lowerIsBetter,
    army: [c.split.army[k], c.prev.army[k]],
    veteran: [c.split.veteran[k], c.prev.veteran[k]],
    unattributed: withUnattributed ? [c.split.unattributed[k], c.prev.unattributed[k]] : undefined,
    total: [c.split.total[k], c.prev.total[k]],
    hook: k,
  });
  const m = (k: keyof SideMetrics, label: string, fm: Fmt, lowerIsBetter: boolean): Row => ({ label, format: fm, lowerIsBetter, army: [c.metrics.army[k], c.prevMetrics.army[k]], veteran: [c.metrics.veteran[k], c.prevMetrics.veteran[k]], total: [c.metrics.total[k], c.prevMetrics.total[k]], hook: k });
  return [f("spend", "usd", true, true), f("leads", "count"), f("submissions", "count"), f("won", "count"), f("lost", "count", true, true), m("cps", "Cost per submission", "usd", true), m("cpw", "Cost per won", "usd", true), f("revenue", "usd", false), m("roas", "ROAS", "ratio", false)];
}

function Cell({ v, row }: { v: [number | null, number | null] | undefined; row: Row }) {
  if (!v) return <td className="num kpi-muted">—</td>;
  return (
    <td className="num">
      <b>{fmt(row.format, v[0])}</b>
      <br />
      <SplitDelta value={v[0]} prev={v[1]} format={row.format} lowerIsBetter={row.lowerIsBetter} />
    </td>
  );
}

function Card({ c, data, isAll }: { c: AccountCard; data: SplitCardsData; isAll: boolean }) {
  const s = c.split;
  const list = rows(c);
  const hooks: Record<string, string | number> = { "data-mkt-sp-spend": s.total.spend.toFixed(2), "data-mkt-sp-leads": s.total.leads, "data-mkt-sp-subs": s.total.submissions, "data-mkt-sp-won": s.total.won, "data-mkt-sp-lost": s.total.lost, "data-mkt-sp-revenue": s.total.revenue.toFixed(2), "data-mkt-sp-army-spend": s.army.spend.toFixed(2), "data-mkt-sp-vet-spend": s.veteran.spend.toFixed(2), "data-mkt-sp-unattr-spend": s.unattributed.spend.toFixed(2) };
  const value: ReactNode = (
    <div className="stat-pair">
      <div>
        <div className="stat-value">{usd(s.total.spend)}</div>
        <div className="note">Spend</div>
      </div>
      <div>
        <div className="stat-value">{usd(s.total.revenue)}</div>
        <div className="note">Revenue (won × value)</div>
      </div>
      <div>
        <div className="stat-value">{fmt("ratio", c.metrics.total.roas)}</div>
        <div className="note">ROAS</div>
      </div>
    </div>
  );
  return (
    <div {...hooks} data-mkt-split-account={c.masked} className="mkt-split-wrap">
      <KpiShell
        id={isAll ? "mkt-split-all" : `mkt-split-${c.masked.replace(/\W/g, "")}`}
        className="kpi-title-xl kpi-chart-auto mkt-split-card"
        title={c.label}
        subtitle={`Army / Veteran / Total by lead outcome share · ${data.rangeLabel}`}
        value={value}
        pill={<span className="pill pill-neutral">{n(c.adsWithSpend)} ad{c.adsWithSpend === 1 ? "" : "s"} with spend</span>}
        goalLine={
          <span>
            Spend share: <b>{pct(s.veteran.spend, s.total.spend)}</b> Veteran · <b>{pct(s.army.spend, s.total.spend)}</b> Army · <b>{pct(s.unattributed.spend, s.total.spend)}</b> unattributed{s.zeroLeadAds ? ` (${n(s.zeroLeadAds)} ad${s.zeroLeadAds === 1 ? "" : "s"} with spend and no lead)` : ""}
          </span>
        }
        deltaLine={
          <span>
            Spend <SplitDelta value={s.total.spend} prev={c.prev.total.spend} format="usd" lowerIsBetter /> · won <SplitDelta value={s.total.won} prev={c.prev.total.won} format="count" /> · revenue <SplitDelta value={s.total.revenue} prev={c.prev.total.revenue} format="usd" /> vs {data.prevLabel}
          </span>
        }
        body={
          <div className="scroll">
            <table className="rep-table mkt-split">
              <thead>
                <tr>
                  <th></th>
                  <th className="num">Army</th>
                  <th className="num">Veteran</th>
                  <th className="num" title="Leads with neither tag (or both), and ads with spend but no lead">Unattributed</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.label} data-mkt-sp-row={r.hook}>
                    <td className="rep-name">
                      <b>{r.label}</b>
                    </td>
                    <Cell v={r.army} row={r} />
                    <Cell v={r.veteran} row={r} />
                    <Cell v={r.unattributed} row={r} />
                    <Cell v={r.total} row={r} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        }
        notes={[
          `Spend — the account's ad-level Meta spend over the range's days, each ad split in the proportion of its GHL leads tagged army, veteran or neither (the unknown leads' share, and ads with spend but no lead, are unattributed); the account is the sum of its ads. Leads — contacts created in the range carrying one of the account's ad ids (an AD ID, or an Adset ID / Campaign ID when the contact has no AD ID; those add to the counts but take no spend). Submissions and Won — the submission ledger and the won events in the range for such contacts. Lost — those leads whose live opportunity has status lost, as the Leads band counts it.`,
          `Revenue — won × ${usd(data.value.army)} (Army) or ${usd(data.value.veteran)} (Veteran), the amounts VCN earns per enrollment (config/marketing-business.json); a won whose contact has no type earns nothing here. ROAS — revenue ÷ spend. Costs are spend ÷ the count on the same side. The small figure under each number is the change against the prior period (${data.prevLabel}); lower is better for spend, lost and costs.`,
        ]}
      />
    </div>
  );
}

export default function SplitCards({ data }: { data: SplitCardsData }) {
  const all = [...data.accounts, data.all];
  const o = data.outside;
  return (
    <>
      {[all.slice(0, 2), all.slice(2, 4), all.slice(4)].filter((r) => r.length).map((row, i) => (
        <div key={i} className="kpi-row cols-2">
          {row.map((c) => (
            <Card key={c.masked} c={c} data={data} isAll={c === data.all} />
          ))}
        </div>
      ))}
      <p className="note" data-mkt-outside-leads={o.leads} data-mkt-outside-subs={o.submissions} data-mkt-outside-won={o.won}>
        Outside the cards: <b>{n(o.leads)}</b> leads, <b>{n(o.submissions)}</b> submissions, <b>{n(o.won)}</b> won and <b>{n(o.lost)}</b> lost in the range carry no Meta ad id{o.unknownIds ? ` (${n(o.unknownIds)} carry ids Meta never sent)` : ""}: attributed by tag or source only in the funnel below, they take no share of spend here. The cards plus these equal the funnel&apos;s totals. Lead types in the range: {n(data.coverage.army)} Army, {n(data.coverage.veteran)} Veteran, {n(data.coverage.unknown)} unknown
        {data.coverage.taggedBoth ? ` (${n(data.coverage.taggedBoth)} tagged both army and veteran, counted as unknown)` : ""}.
      </p>
    </>
  );
}
