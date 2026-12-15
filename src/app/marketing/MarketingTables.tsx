"use client";

// Campaign / ad set / ad tables for the Marketing page: three tabs, every
// column sortable (click a heading; click again to flip), the ad's creative
// thumbnail where Meta supplies one, and submissions per $1,000 of spend for
// the row's campaign group (GHL knows the campaign a contact came from by
// tag or source, never the ad set or ad, so the figure is the group's and
// says so).

import { useMemo, useState } from "react";
import { n, usd } from "@/lib/marketing/format";
import type { TableRow } from "@/lib/marketing/data";

type Level = "campaigns" | "adsets" | "ads";
type SortKey = "name" | "parent" | "group" | "status" | "spend" | "impressions" | "clicks" | "ctr" | "cpm" | "cpc" | "leads" | "cpl" | "freq" | "subsPer1k";

const money = (v: number | null, digits = 2) => (v === null ? "—" : v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits }));
const num = (v: number | null, digits = 1) => (v === null ? "—" : v.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits }));

function sortValue(r: TableRow, k: SortKey): string | number | null {
  switch (k) {
    case "name":
      return r.name.toLowerCase();
    case "parent":
      return r.parent.toLowerCase();
    case "group":
      return r.groupLabel.toLowerCase();
    case "status":
      return r.status.toLowerCase();
    case "spend":
      return r.meta.spend;
    case "impressions":
      return r.meta.impressions;
    case "clicks":
      return r.meta.clicks;
    case "ctr":
      return r.ctr;
    case "cpm":
      return r.cpm;
    case "cpc":
      return r.cpc;
    case "leads":
      return r.meta.leads;
    case "cpl":
      return r.cpl;
    case "freq":
      return r.freq;
    case "subsPer1k":
      return r.subsPer1k;
  }
}

const COLUMNS: { key: SortKey; label: string; num?: boolean; title?: string }[] = [
  { key: "name", label: "Name" },
  { key: "parent", label: "In" },
  { key: "group", label: "Campaign (mapped)", title: "The config/marketing.json entry the Meta campaign's name matches" },
  { key: "status", label: "Status" },
  { key: "spend", label: "Spend", num: true },
  { key: "impressions", label: "Impr.", num: true },
  { key: "clicks", label: "Clicks", num: true },
  { key: "ctr", label: "CTR", num: true, title: "Clicks ÷ impressions" },
  { key: "cpm", label: "CPM", num: true, title: "Spend per 1,000 impressions" },
  { key: "cpc", label: "CPC", num: true, title: "Spend per click" },
  { key: "leads", label: "Leads", num: true, title: "Meta's lead results (forms plus website leads)" },
  { key: "cpl", label: "CPL", num: true, title: "Spend per Meta lead" },
  { key: "freq", label: "Freq.", num: true, title: "Average times a person saw the ads per day (impressions-weighted)" },
  { key: "subsPer1k", label: "Subs / $1k", num: true, title: "Submissions per $1,000 of spend, for the row's mapped campaign (GHL records the campaign, not the ad set or ad)" },
];

export default function MarketingTables({ tables, rangeLabel }: { tables: { campaigns: TableRow[]; adsets: TableRow[]; ads: TableRow[] }; rangeLabel: string }) {
  const [level, setLevel] = useState<Level>("campaigns");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "spend", dir: "desc" });
  const [expanded, setExpanded] = useState(false);
  const rows = useMemo(() => {
    const list = [...tables[level]];
    list.sort((a, b) => {
      const va = sortValue(a, sort.key);
      const vb = sortValue(b, sort.key);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
      return sort.dir === "asc" ? c : -c;
    });
    return list;
  }, [tables, level, sort]);
  const shown = expanded ? rows : rows.slice(0, 25);
  const click = (k: SortKey) => setSort((s) => (s.key === k ? { key: k, dir: s.dir === "asc" ? "desc" : "asc" } : { key: k, dir: k === "name" || k === "parent" || k === "group" || k === "status" ? "asc" : "desc" }));
  const levelLabel = level === "campaigns" ? "campaigns" : level === "adsets" ? "ad sets" : "ads";
  return (
    <div className="mkt-tables" data-mkt-table-level={level} data-mkt-table-rows={tables[level].length}>
      <div className="tp-chart-head">
        <div className="tp-toggle" role="tablist" aria-label="Level">
          {(["campaigns", "adsets", "ads"] as Level[]).map((l) => (
            <button key={l} type="button" role="tab" aria-selected={level === l} className={level === l ? "active" : undefined} onClick={() => setLevel(l)}>
              {l === "campaigns" ? "Campaigns" : l === "adsets" ? "Ad sets" : "Ads"} <span className="note">({n(tables[l].length)})</span>
            </button>
          ))}
        </div>
        <span className="note">{rangeLabel} · with any delivery in the range · click a heading to sort</span>
      </div>
      <div className="scroll">
        <table className="rep-table mkt-table">
          <thead>
            <tr>
              {level === "ads" ? <th className="mkt-thumb-col">Creative</th> : null}
              {COLUMNS.map((c) => (
                <th key={c.key} className={`${c.num ? "num " : ""}mkt-sort${sort.key === c.key ? ` is-${sort.dir}` : ""}`} title={c.title}>
                  <button type="button" onClick={() => click(c.key)}>
                    {c.label}
                    <span className="mkt-sort-arrow" aria-hidden="true">
                      {sort.key === c.key ? (sort.dir === "asc" ? "▲" : "▼") : ""}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length + (level === "ads" ? 1 : 0)} className="note">
                  No {levelLabel} with delivery in this range.
                </td>
              </tr>
            ) : null}
            {shown.map((r) => (
              <tr key={r.id} data-mkt-row={r.id} data-mkt-row-spend={r.meta.spend.toFixed(2)}>
                {level === "ads" ? (
                  <td className="mkt-thumb-col">
                    {r.thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.thumbnail} alt="" width={48} height={48} className="mkt-thumb" loading="lazy" referrerPolicy="no-referrer" />
                    ) : (
                      <span className="mkt-thumb mkt-thumb-none" title="Meta supplied no thumbnail for this creative" />
                    )}
                  </td>
                ) : null}
                <td className="rep-name">
                  <b title={r.id}>{r.name}</b>
                  {r.title ? <span className="note mkt-ad-title"> · {r.title}</span> : null}
                </td>
                <td className="note">{r.parent}</td>
                <td>
                  {r.groupKey === "unmapped" ? (
                    <span className="pill pill-warn">unmapped</span>
                  ) : (
                    <>
                      {r.groupLabel}
                      {r.groupBy === "ads" ? (
                        <span className="note" title="The campaign name matches no pattern in config/marketing.json; its ad set and ad text does">
                          {" "}
                          · by ad text
                        </span>
                      ) : null}
                    </>
                  )}
                </td>
                <td className="note">{r.status.toLowerCase().replace(/_/g, " ")}</td>
                <td className="num">{usd(r.meta.spend)}</td>
                <td className="num">{n(r.meta.impressions)}</td>
                <td className="num">{n(r.meta.clicks)}</td>
                <td className="num">{r.ctr === null ? "—" : `${num(r.ctr, 2)}%`}</td>
                <td className="num">{money(r.cpm)}</td>
                <td className="num">{money(r.cpc)}</td>
                <td className="num">{n(r.meta.leads)}</td>
                <td className="num">{money(r.cpl)}</td>
                <td className="num">{num(r.freq, 2)}</td>
                <td className="num" title={r.subsShared ? "The mapped campaign's figure: several Meta campaigns share it" : undefined}>
                  {r.subsPer1k === null ? "—" : `${num(r.subsPer1k, 1)}${r.subsShared ? "*" : ""}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 25 ? (
        <div className="tbl-collapsible-bar">
          <span className="note">{expanded ? `All ${n(rows.length)} rows shown` : `Top 25 of ${n(rows.length)} ${levelLabel} by the sort`}</span>
          <button type="button" className="kpi-details-btn" onClick={() => setExpanded((v) => !v)}>
            {expanded ? "Show top 25" : "Show all"}
          </button>
        </div>
      ) : null}
      <p className="note">
        Figures are the sum of the daily insights for the row over the days of the range (Meta&apos;s day is the ad account&apos;s timezone). Subs / $1k marked * is the mapped campaign&apos;s figure shared by every row under it: GHL records which campaign a contact
        came from (by tag or source), never the ad set or ad. Thumbnails are Meta&apos;s own preview images and expire after a while; the next sync refreshes them.
      </p>
    </div>
  );
}
