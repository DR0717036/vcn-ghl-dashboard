"use client";

// The "By ad" table on the Marketing page (owner request 2026-12-16;
// docs/DECISIONS.md #107): GHL leads, submissions and wons attributed to the
// Meta ad they came from (the contact's AD ID, then Adset ID, then Campaign
// ID, then the tag/source campaign), with the ad's spend and cost per
// submission. A toggle groups the same contacts by ad set or by campaign;
// every column sorts; the default order is submissions, highest first. No
// Opportunity Value here: Won is a count.

import { useMemo, useState } from "react";
import { n, usd } from "@/lib/marketing/format";
import type { ByAdRow, ViewLevel } from "@/lib/marketing/byAd";

type SortKey = "name" | "adset" | "campaign" | "page" | "spend" | "metaLeads" | "leads" | "submissions" | "cps" | "won";

const money = (v: number | null) => (v === null ? "—" : v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }));

function sortValue(r: ByAdRow, k: SortKey): string | number | null {
  switch (k) {
    case "name":
      return r.name.toLowerCase();
    case "adset":
      return r.adsetName?.toLowerCase() ?? null;
    case "campaign":
      return r.campaignName?.toLowerCase() ?? null;
    case "page":
      return r.page?.toLowerCase() ?? null;
    case "spend":
      return r.spend;
    case "metaLeads":
      return r.metaLeads;
    case "leads":
      return r.leads;
    case "submissions":
      return r.submissions;
    case "cps":
      return r.cps;
    case "won":
      return r.won;
  }
}

const VIEW_LABEL: Record<ViewLevel, string> = { ad: "Ad", adset: "Ad set", campaign: "Campaign" };

export default function ByAdTable({ views, rangeLabel }: { views: Record<ViewLevel, ByAdRow[]>; rangeLabel: string }) {
  const [view, setView] = useState<ViewLevel>("ad");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "submissions", dir: "desc" });
  const [expanded, setExpanded] = useState(false);
  const columns = useMemo(() => {
    const cols: { key: SortKey; label: string; num?: boolean; title?: string }[] = [{ key: "name", label: VIEW_LABEL[view] === "Ad" ? "Ad name" : VIEW_LABEL[view] }];
    if (view === "ad") cols.push({ key: "adset", label: "Ad set" });
    if (view !== "campaign") cols.push({ key: "campaign", label: "Campaign" });
    cols.push(
      { key: "page", label: "Page", title: "From the contact's GHL source (\"Facebook form lead (<page>)\") when it carries one, else the ad account's page" },
      { key: "spend", label: "Spend", num: true, title: "The Meta object's spend over the range's days" },
      { key: "metaLeads", label: "Meta leads", num: true, title: "Meta's own lead results for the object" },
      { key: "leads", label: "Leads (GHL)", num: true, title: "GHL contacts created in the range that carry this id" },
      { key: "submissions", label: "Submissions", num: true, title: "Submission ledger entries in the range whose contact carries this id" },
      { key: "cps", label: "Cost / sub", num: true, title: "Spend ÷ submissions" },
      { key: "won", label: "Won", num: true, title: "Opportunities that became won in the range whose contact carries this id (a count, not a value)" },
    );
    return cols;
  }, [view]);
  const rows = useMemo(() => {
    const list = [...views[view]];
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
  }, [views, view, sort]);
  const shown = expanded ? rows : rows.slice(0, 25);
  const totals = views[view].reduce((t, r) => ({ spend: t.spend + (r.spend ?? 0), metaLeads: t.metaLeads + (r.metaLeads ?? 0), leads: t.leads + r.leads, submissions: t.submissions + r.submissions, won: t.won + r.won }), { spend: 0, metaLeads: 0, leads: 0, submissions: 0, won: 0 });
  const click = (k: SortKey) => setSort((s) => (s.key === k ? { key: k, dir: s.dir === "asc" ? "desc" : "asc" } : { key: k, dir: k === "name" || k === "adset" || k === "campaign" || k === "page" ? "asc" : "desc" }));
  return (
    <div className="mkt-byad" data-mkt-byad-view={view} data-mkt-byad-rows={views[view].length}>
      <div className="tp-chart-head">
        <div className="tp-toggle" role="tablist" aria-label="Group by">
          {(["ad", "adset", "campaign"] as ViewLevel[]).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? "active" : undefined} onClick={() => setView(v)}>
              By {VIEW_LABEL[v].toLowerCase()} <span className="note">({n(views[v].length)})</span>
            </button>
          ))}
        </div>
        <span className="note">{rangeLabel} · click a heading to sort · default: submissions, highest first</span>
      </div>
      <div className="scroll">
        <table className="rep-table mkt-table mkt-byad-table">
          <thead>
            <tr>
              {view === "ad" ? <th className="mkt-thumb-col">Creative</th> : null}
              {columns.map((c) => (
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
                <td colSpan={columns.length + (view === "ad" ? 1 : 0)} className="note">
                  No contacts or spend in this range.
                </td>
              </tr>
            ) : null}
            {shown.map((r) => (
              <tr key={r.key} data-mkt-byad-row={r.key} data-mkt-byad-leads-row={r.leads} data-mkt-byad-subs-row={r.submissions} data-mkt-byad-won-row={r.won} className={r.level === "group" ? "mkt-byad-fallback" : undefined}>
                {view === "ad" ? (
                  <td className="mkt-thumb-col">
                    {r.thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.thumbnail} alt="" width={48} height={48} className="mkt-thumb" loading="lazy" referrerPolicy="no-referrer" />
                    ) : (
                      <span className="mkt-thumb mkt-thumb-none" title={r.level === "ad" && r.known ? "Meta supplied no thumbnail for this creative" : "Not a single ad"} />
                    )}
                  </td>
                ) : null}
                <td className="rep-name">
                  <b title={r.note ?? undefined}>{r.name}</b>
                  {r.note ? <span className="note mkt-ad-title"> · {r.level === "group" ? "tag / source fallback" : r.known ? "rolled up" : "unknown to Meta"}</span> : null}
                </td>
                {view === "ad" ? <td className="note">{r.adsetName ?? "—"}</td> : null}
                {view !== "campaign" ? <td className="note">{r.campaignName ?? "—"}</td> : null}
                <td className="note" title={r.pageFrom === "source" ? "From the contacts' GHL source" : r.pageFrom === "account" ? "The ad account's page (config/marketing.json)" : undefined}>
                  {r.page ?? "—"}
                  {r.pageFrom === "account" ? <span className="note"> · account</span> : null}
                </td>
                <td className="num">{r.spend === null ? "—" : usd(r.spend)}</td>
                <td className="num">{r.metaLeads === null ? "—" : n(r.metaLeads)}</td>
                <td className="num">{n(r.leads)}</td>
                <td className="num">
                  <b>{n(r.submissions)}</b>
                </td>
                <td className="num">{money(r.cps)}</td>
                <td className="num">{n(r.won)}</td>
              </tr>
            ))}
            <tr className="rep-total" data-mkt-byad-spend={totals.spend.toFixed(2)} data-mkt-byad-leads={totals.leads} data-mkt-byad-subs={totals.submissions} data-mkt-byad-won={totals.won}>
              {view === "ad" ? <td className="mkt-thumb-col"></td> : null}
              <td className="rep-name">
                <b>All rows</b>
              </td>
              {view === "ad" ? <td></td> : null}
              {view !== "campaign" ? <td></td> : null}
              <td></td>
              <td className="num">{usd(totals.spend)}</td>
              <td className="num">{n(totals.metaLeads)}</td>
              <td className="num">{n(totals.leads)}</td>
              <td className="num">
                <b>{n(totals.submissions)}</b>
              </td>
              <td className="num">{totals.spend > 0 && totals.submissions > 0 ? money(totals.spend / totals.submissions) : "—"}</td>
              <td className="num">{n(totals.won)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {rows.length > 25 ? (
        <div className="tbl-collapsible-bar">
          <span className="note">{expanded ? `All ${n(rows.length)} rows shown` : `Top 25 of ${n(rows.length)} rows by the sort`}</span>
          <button type="button" className="kpi-details-btn" onClick={() => setExpanded((v) => !v)}>
            {expanded ? "Show top 25" : "Show all"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
