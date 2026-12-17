// The per-account cards and the All accounts card (owner request 2026-12-16;
// docs/DECISIONS.md #108, #110): spend, leads, submissions, won, lost, cost
// per submission, cost per won, revenue and ROAS, each as Army / Veteran /
// Total (the unattributed share beside spend, split into ads with no GHL
// leads and leads of unknown type), with the change against the prior
// period under every figure; on a range still in progress the won, revenue
// and ROAS changes are marked "early". Lead type is the pipeline of the
// contact's most recently updated opportunity, tags only when it has none.
// Decision #111: every lead counts, not only those with a Meta ad id — a lead
// without one is placed on an account by its source, form name or tag; each
// card says how many of its leads were ad-level attributed, and the leads no
// rule could place sit in one "Unplaced" row under the All accounts card.
// Decision #116: spend by ad, not by lead count — each ad's spend goes to its
// own leads' types, a tracking-gap ad's spend is assigned to the account's
// no-id leads, and lead-count share is only the fallback; the headline cost
// per won is the trailing window's, the range's is "wons landed in range";
// the funder's return (NGT earned, NGT ROAS) sits on every card; the All
// accounts card carries the median days from lead to won by type.
// Server component. Won is a count; revenue is won x the enrollment value in
// config/marketing-business.json, never GHL's Opportunity Value.

import type { ReactNode } from "react";
import { n, usd } from "@/lib/marketing/format";
import { unknownTypeSpend, type AccountCard, type SplitCards as SplitCardsData } from "@/lib/marketing/outcomes";
import type { SideFigures, SideMetrics } from "@/lib/marketing/split";
import KpiShell from "../KpiShell";

type Fmt = "usd" | "count" | "ratio";
const fmt = (f: Fmt, v: number | null): string => (v === null ? "—" : f === "usd" ? usd(v) : f === "ratio" ? `${v.toFixed(2)}×` : n(v));
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");

/** Change against the prior period, small, colored by whether it is an improvement. */
export function SplitDelta({ value, prev, format, lowerIsBetter = false, early = false }: { value: number | null; prev: number | null; format: Fmt; lowerIsBetter?: boolean; early?: boolean }) {
  const earlyMark = early ? (
    <span className="mkt-early" title="The range is still in progress: wons and the figures built on them land later than spend, so this change is early and will move.">
      early
    </span>
  ) : null;
  if (value === null || prev === null)
    return (
      <span className="mkt-delta kpi-muted">
        {prev === null && value !== null ? "new" : "—"}
        {earlyMark}
      </span>
    );
  const diff = value - prev;
  if (Math.abs(diff) < (format === "ratio" ? 0.005 : format === "usd" ? 0.5 : 0.5))
    return (
      <span className="mkt-delta delta-flat">
        ± 0{earlyMark}
      </span>
    );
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
      {earlyMark}
    </span>
  );
}

interface Row {
  label: string;
  format: Fmt;
  lowerIsBetter?: boolean;
  /** Built on wons, so "early" while the range is in progress. */
  early?: boolean;
  /** Text under the figure instead of a change against the prior period (a trailing-window row has no prior period). */
  noDelta?: string;
  army: [number | null, number | null];
  veteran: [number | null, number | null];
  unattributed?: [number | null, number | null];
  total: [number | null, number | null];
  hook: string;
}

function rows(c: AccountCard, trailingDays: number, funderName: string, earnsPerWon: number | null): Row[] {
  const f = (k: keyof SideFigures, fm: Fmt, withUnattributed = true, lowerIsBetter = false, early = false): Row => ({
    label: k === "spend" ? "Spend" : k === "leads" ? "Leads" : k === "submissions" ? "Submissions" : k === "won" ? "Won" : k === "lost" ? "Lost" : "Revenue",
    format: fm,
    lowerIsBetter,
    early,
    army: [c.split.army[k], c.prev.army[k]],
    veteran: [c.split.veteran[k], c.prev.veteran[k]],
    unattributed: withUnattributed ? [c.split.unattributed[k], c.prev.unattributed[k]] : undefined,
    total: [c.split.total[k], c.prev.total[k]],
    hook: k,
  });
  const m = (k: keyof SideMetrics, label: string, fm: Fmt, lowerIsBetter: boolean, early = false): Row => ({ label, format: fm, lowerIsBetter, early, army: [c.metrics.army[k], c.prevMetrics.army[k]], veteran: [c.metrics.veteran[k], c.prevMetrics.veteran[k]], total: [c.metrics.total[k], c.prevMetrics.total[k]], hook: k });
  const t = c.trailing.metrics;
  const trailing: Row = { label: `Cost per won · trailing ${trailingDays}d`, format: "usd", lowerIsBetter: true, noDelta: c.trailing.windowText, army: [t.army.cpw, null], veteran: [t.veteran.cpw, null], total: [t.total.cpw, null], hook: "cpw-trailing" };
  const prevEarn = earnsPerWon === null ? null : c.prev.veteran.won * earnsPerWon;
  const prevRoas = earnsPerWon === null || c.prev.total.spend <= 0 ? null : (c.prev.veteran.won * earnsPerWon) / c.prev.total.spend;
  const ngt: Row[] =
    earnsPerWon === null
      ? []
      : [
          { label: `${funderName} earned · Veteran won × ${usd(earnsPerWon)}`, format: "usd", early: true, army: [null, null], veteran: [c.ngt.earnings, prevEarn], total: [c.ngt.earnings, prevEarn], hook: "ngt-earned" },
          { label: `${funderName} ROAS · earned ÷ all spend`, format: "ratio", early: true, army: [null, null], veteran: [null, null], total: [c.ngt.roas, prevRoas], hook: "ngt-roas" },
        ];
  return [f("spend", "usd", true, true), f("leads", "count"), f("submissions", "count"), f("won", "count", true, false, true), f("lost", "count", true, true), m("cps", "Cost per submission", "usd", true), trailing, m("cpw", "Cost per won · wons landed in range", "usd", true, true), f("revenue", "usd"), m("roas", "ROAS", "ratio", false, true), ...ngt];
}

function Cell({ v, row, partial }: { v: [number | null, number | null] | undefined; row: Row; partial: boolean }) {
  if (!v) return <td className="num kpi-muted">—</td>;
  return (
    <td className="num">
      <b>{fmt(row.format, v[0])}</b>
      <br />
      {row.noDelta ? <span className="mkt-delta kpi-muted">{row.noDelta}</span> : <SplitDelta value={v[0]} prev={v[1]} format={row.format} lowerIsBetter={row.lowerIsBetter} early={partial && Boolean(row.early)} />}
    </td>
  );
}

function Card({ c, data, isAll, typeRule, funderName }: { c: AccountCard; data: SplitCardsData; isAll: boolean; typeRule: string; funderName: string }) {
  const s = c.split;
  const list = rows(c, data.trailingDays, funderName, data.earnsPerWon);
  const dw = data.daysToWon;
  const noLead = s.noLeadSpend;
  const unknownType = unknownTypeSpend(s);
  const hooks: Record<string, string | number> = {
    "data-mkt-sp-nolead-spend": noLead.toFixed(2),
    "data-mkt-sp-spend": s.total.spend.toFixed(2),
    "data-mkt-sp-leads": s.total.leads,
    "data-mkt-sp-subs": s.total.submissions,
    "data-mkt-sp-won": s.total.won,
    "data-mkt-sp-lost": s.total.lost,
    "data-mkt-sp-revenue": s.total.revenue.toFixed(2),
    "data-mkt-sp-army-spend": s.army.spend.toFixed(2),
    "data-mkt-sp-vet-spend": s.veteran.spend.toFixed(2),
    "data-mkt-sp-unattr-spend": s.unattributed.spend.toFixed(2),
    "data-mkt-sp-gap-spend": s.gapSpend.toFixed(2),
    "data-mkt-sp-fallback-spend": s.fallbackSpend.toFixed(2),
    "data-mkt-sp-tr-spend": c.trailing.split.total.spend.toFixed(2),
    "data-mkt-sp-tr-won": c.trailing.split.total.won,
    "data-mkt-sp-ngt-earned": c.ngt.earnings === null ? "" : c.ngt.earnings.toFixed(2),
    ...(isAll ? { "data-mkt-days-won-army": dw.army ?? "", "data-mkt-days-won-vet": dw.veteran ?? "", "data-mkt-days-won-all": dw.all ?? "" } : {}),
    "data-mkt-sp-attr-ad": c.attributed.adLevel,
    "data-mkt-sp-attr-coarse": c.attributed.coarse,
    "data-mkt-sp-attr-placed": c.attributed.placed,
  };
  const attrPct = s.total.leads > 0 ? `${Math.round((c.attributed.adLevel / s.total.leads) * 100)}%` : "—";
  const value: ReactNode = (
    <div className="stat-pair">
      <div>
        <div className="stat-value">{fmt("usd", c.trailing.metrics.total.cpw)}</div>
        <div className="note" title={`Spend ÷ wons over ${c.trailing.windowText}: ${usd(c.trailing.split.total.spend)} over ${n(c.trailing.split.total.won)} won`}>
          Cost / won · trailing {n(data.trailingDays)}d
        </div>
      </div>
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
        subtitle={`Army / Veteran / Total · ${data.spendRule} · ${data.rangeLabel}`}
        value={value}
        pill={
          <span className="pill pill-neutral" title="Leads carrying one of the account's AD IDs, out of every lead on the card (the rest carry an Adset / Campaign ID only, or were placed on the account by source, form name or tag)">
            ad-level attributed: {n(c.attributed.adLevel)} of {n(s.total.leads)} leads ({attrPct}) · {n(c.adsWithSpend)} ad{c.adsWithSpend === 1 ? "" : "s"} with spend
          </span>
        }
        goalLine={
          <span>
            {c.attributed.placed || c.attributed.coarse ? (
              <>
                Leads: <b>{n(c.attributed.adLevel)}</b> by AD ID{c.attributed.coarse ? <>, <b>{n(c.attributed.coarse)}</b> by Adset / Campaign ID only</> : null}, <b>{n(c.attributed.placed)}</b> placed on the account by source, form or tag · {" "}
              </>
            ) : null}
            Spend share: <b>{pct(s.veteran.spend, s.total.spend)}</b> Veteran · <b>{pct(s.army.spend, s.total.spend)}</b> Army · <b>{pct(s.unattributed.spend, s.total.spend)}</b> unattributed, of which <b>{usd(noLead)}</b> on {n(s.zeroLeadAds)} ad{s.zeroLeadAds === 1 ? "" : "s"} with no GHL lead and <b>{usd(unknownType)}</b> on leads of unknown type
            {" · "}tracking-gap spend assigned to no-id leads: <b>{usd(s.gapSpend)}</b>
            {s.gapAds ? ` across ${n(s.gapAds)} ad${s.gapAds === 1 ? "" : "s"}` : ""}
            {s.fallbackSpend > 0 ? <> · no tracking-gap ad here, so <b>{usd(s.fallbackSpend)}</b> was shared by lead count (the fallback rule)</> : null}
          </span>
        }
        deltaLine={
          <span>
            {isAll ? (
              <>
                Median days lead → won (wons landed in range): Army <b>{dw.army === null ? "—" : n(dw.army)}</b>
                {dw.sample.army ? <span className="note"> ({n(dw.sample.army)})</span> : null} · Veteran <b>{dw.veteran === null ? "—" : n(dw.veteran)}</b>
                {dw.sample.veteran ? <span className="note"> ({n(dw.sample.veteran)})</span> : null} ·{" "}
              </>
            ) : null}
            Spend <SplitDelta value={s.total.spend} prev={c.prev.total.spend} format="usd" lowerIsBetter /> · won <SplitDelta value={s.total.won} prev={c.prev.total.won} format="count" early={data.partial} /> · revenue <SplitDelta value={s.total.revenue} prev={c.prev.total.revenue} format="usd" early={data.partial} /> vs {data.prevLabel}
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
                  <th className="num" title="Leads of unknown type (no program opportunity and no usable tag), and ads with spend but no GHL lead">Unattributed</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.label} data-mkt-sp-row={r.hook}>
                    <td className="rep-name">
                      <b>{r.label}</b>
                    </td>
                    <Cell v={r.army} row={r} partial={data.partial} />
                    <Cell v={r.veteran} row={r} partial={data.partial} />
                    <Cell v={r.unattributed} row={r} partial={data.partial} />
                    <Cell v={r.total} row={r} partial={data.partial} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        }
        notes={[
          `Spend — the account's ad-level Meta spend over the range's days, split by ad (decision #116): an ad's spend goes to the types of its own ad-id attributed GHL leads; a tracking-gap ad (Meta reports leads, GHL id-leads under the cutoff share of them) has its spend assigned to the account's no-id leads — leads placed on the account by source, form name or tag, and contacts known only to an ad set or campaign — by those leads' type shares, in proportion to each gap ad's Meta lead count (the goal line shows how much); an ad with spend and no Meta lead and no GHL lead is unattributed, and so is the unknown-type leads' share. Lead-count share over every lead is used only when the account has no-id leads but no tracking-gap ad (the goal line says so). The headline cost per won is the trailing ${n(data.trailingDays)}-day window's (${data.trailingText}): its spend ÷ its wons; the range row counts the wons landed in the range. Lead type: ${typeRule}`,
          `Revenue — won × ${usd(data.value.army)} (Army) or ${usd(data.value.veteran)} (Veteran), the amounts VCN earns per enrollment (config/marketing-business.json), split by the same rule as spend; a won whose contact has no type earns nothing here. ROAS — revenue ÷ spend. Costs are spend ÷ the count on the same side. The small figure under each number is the change against the prior period (${data.prevLabel}); lower is better for spend, lost and costs.${data.partial ? " The range is still in progress, so the changes in won, cost per won, revenue and ROAS are marked early: wons land weeks after the spend that produced them." : ""}`,
        ]}
      />
    </div>
  );
}

export default function SplitCards({ data, typeRule, funderName = "Funder" }: { data: SplitCardsData; typeRule: string; funderName?: string }) {
  const all = [...data.accounts, data.all];
  const o = data.outside;
  const pc = data.placement;
  const cov = data.coverage;
  return (
    <>
      {[all.slice(0, 2), all.slice(2, 4), all.slice(4)].filter((r) => r.length).map((row, i) => (
        <div key={i} className="kpi-row cols-2">
          {row.map((c) => (
            <Card key={c.masked} c={c} data={data} isAll={c === data.all} typeRule={typeRule} funderName={funderName} />
          ))}
        </div>
      ))}
      <div className="scroll">
        <table className="rep-table mkt-split mkt-unplaced" data-mkt-unplaced-leads={o.leads}>
          <thead>
            <tr>
              <th>Not on any card</th>
              <th className="num">Leads</th>
              <th className="num">Submissions</th>
              <th className="num">Won</th>
              <th className="num">Lost</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            <tr data-mkt-outside-leads={o.leads} data-mkt-outside-subs={o.submissions} data-mkt-outside-won={o.won}>
              <td className="rep-name">
                <b>Unplaced</b>
              </td>
              <td className="num">
                <b>{n(o.leads)}</b>
              </td>
              <td className="num">{n(o.submissions)}</td>
              <td className="num">{n(o.won)}</td>
              <td className="num">{n(o.lost)}</td>
              <td className="note">
                No usable Meta id and no placement rule matched (source names no Facebook page, no Zapier source / form name and no tag in config/marketing.json points at a connected account{o.unknownIds ? `; ${n(o.unknownIds)} carry ids Meta never sent` : ""}). Not guessed onto any ad or account; in the funnel below by tag or source. The cards plus this row equal the funnel&apos;s totals.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="note" data-mkt-placement-page={pc.page} data-mkt-placement-source={pc.source} data-mkt-placement-tag={pc.tag} data-mkt-placement-none={pc.none}>
        Leads without a usable Meta id in the range: <b>{n(pc.page + pc.source + pc.tag + pc.none)}</b> — placed by page name <b>{n(pc.page)}</b>, by source / form name <b>{n(pc.source)}</b>, by tag <b>{n(pc.tag)}</b>, unplaced <b>{n(pc.none)}</b> (the rule counts since the last sync are under Settings › Mapping). Lead types in the range: {n(cov.army)} Army, {n(cov.veteran)} Veteran, {n(cov.unknown)} unknown — {n(cov.byPipeline)} typed by their opportunity&apos;s pipeline, {n(cov.byTags)} by tags alone, {n(cov.untyped)} with neither
        {cov.taggedBoth ? ` (${n(cov.taggedBoth)} carry both tags; the pipeline decides where there is one, otherwise unknown)` : ""}.
      </p>
    </>
  );
}
