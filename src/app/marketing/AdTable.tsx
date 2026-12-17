"use client";

// The one ad table every per-ad card on the Marketing page renders (owner
// request 2026-12-17; docs/DECISIONS.md #110): By ad, Active ads, Enrollments
// by ad, Funnel per ad, Cohort and Fatigue all show AdTableRow from
// src/lib/marketing/outcomes.ts, so the same ad carries the same leads, type
// split, submissions and wons in every table (the reconcile check reads the
// data-ad-* hooks on every row to prove it). One consistent column set, Ad
// ID and start date on every row, budgets only on the row of the level that
// owns them, rows under the small-test spend folded into one expandable row,
// every column sortable. Won is a count; no Opportunity Value here.

import { useMemo, useState, type ReactNode } from "react";
import type { ViewLevel } from "@/lib/marketing/adjoin";
import { n, usd } from "@/lib/marketing/format";
import { collapseSmallTests } from "@/lib/marketing/rules";
import { sumRows, type AdTableRow } from "@/lib/marketing/tableRows";

export type AdTablePreset = "byad" | "active" | "enrollments" | "funnel" | "cohort" | "fatigue";

type ColId =
  | "name"
  | "id"
  | "start"
  | "adset"
  | "campaign"
  | "page"
  | "status"
  | "budget"
  | "days"
  | "spend"
  | "metaLeads"
  | "leads"
  | "match"
  | "types"
  | "appts"
  | "held"
  | "leadAppt"
  | "leadSub"
  | "subs"
  | "won"
  | "lost"
  | "lostRate"
  | "cps"
  | "cpw"
  | "revenue"
  | "roas"
  | "ngt"
  | "cohortSubs"
  | "cohortWon"
  | "cohortCps"
  | "cohortCpw"
  | "cpwTrailing"
  | "perK"
  | "spendWindow"
  | "freq"
  | "ctr"
  | "ctrPrior"
  | "cpm"
  | "cpsWindow"
  | "cpsPrior";

interface Col {
  id: ColId;
  label: string;
  title?: string;
  num?: boolean;
  /** Sort value; null sorts last. */
  value: (r: AdTableRow) => string | number | null;
  cell: (r: AdTableRow, ctx: CellCtx) => ReactNode;
  /** Direction of the first click. */
  dir: "asc" | "desc";
}

interface CellCtx {
  view: ViewLevel;
  preset: AdTablePreset;
}

const money = (v: number | null | undefined) => (v === null || v === undefined ? "—" : usd(v));
const money2 = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }));
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
const pctOf = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`);
const ratio = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v.toFixed(2)}×`);
const num = (v: number | null | undefined) => (v === null || v === undefined ? "—" : n(v));
const dec = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? "—" : v.toFixed(d));
const rate = (a: number, b: number) => (b > 0 ? a / b : null);

function Badges({ r, preset }: { r: AdTableRow; preset: AdTablePreset }) {
  return (
    <>
      {r.best ? (
        <span className="pill pill-ok mkt-badge" title="One of the three cheapest trailing costs per won among active ads, at or under the cost-per-won threshold for the ad's majority lead type, no tracking gap">
          best #{r.best}
        </span>
      ) : null}
      {r.flagged ? (
        <span className="pill pill-warn mkt-badge" title={r.flagReason ?? undefined}>
          spend, no submission
        </span>
      ) : null}
      {r.trackingGap ? (
        <span className="pill pill-info mkt-badge" title={`GHL leads are ${pctOf(r.matchRate)} of Meta's lead count for this ad; under the cutoff, so the ad's leads are not reaching GHL with their ids and no verdict is given on it.`}>
          tracking gap
        </span>
      ) : null}
      {r.level === "ad" && r.known && r.confidence === "low" ? (
        <span className="pill pill-neutral mkt-badge mkt-conf-low" title="Fewer submissions or wons over the trailing 90-day window than the confidence rule asks for; treat the costs as a weak signal.">
          low confidence
        </span>
      ) : null}
      {preset === "fatigue" && r.fatigue ? (
        <span className="pill pill-warn mkt-badge" title="Frequency above the limit and CTR down more than the cutoff against the prior window.">
          fatigue
        </span>
      ) : null}
      {preset === "cohort" && r.maturing ? (
        <span className="pill pill-neutral mkt-badge" title="The youngest lead in this cohort is under the maturing age; submissions and wons are still coming in.">
          still maturing
        </span>
      ) : null}
    </>
  );
}

const COLS: Record<ColId, Col> = {
  name: {
    id: "name",
    label: "Ad",
    value: (r) => r.name.toLowerCase(),
    dir: "asc",
    cell: (r, c) => (
      <>
        <b title={r.note ?? undefined}>{r.name}</b>
        <Badges r={r} preset={c.preset} />
        {r.note ? <span className="note mkt-ad-title"> · {r.level === "group" ? "tag / source fallback" : r.known ? "rolled up" : "unknown to Meta"}</span> : null}
      </>
    ),
  },
  id: { id: "id", label: "Ad ID", title: "The Meta id of the object in this row", value: (r) => r.id, dir: "asc", cell: (r) => (r.id ? <span className="mkt-id">{r.id}</span> : <span className="note">—</span>) },
  start: { id: "start", label: "Start", title: "First day the Meta object existed (from Meta's created time, New York)", value: (r) => r.startDay, dir: "desc", cell: (r) => <span className="note">{r.startDay ?? "—"}</span> },
  adset: { id: "adset", label: "Ad set", value: (r) => r.adsetName?.toLowerCase() ?? null, dir: "asc", cell: (r) => <span className="note">{r.adsetName ?? "—"}</span> },
  campaign: { id: "campaign", label: "Campaign", value: (r) => r.campaignName?.toLowerCase() ?? null, dir: "asc", cell: (r) => <span className="note">{r.campaignName ?? "—"}</span> },
  page: {
    id: "page",
    label: "Page / account",
    title: 'The Facebook page from the contact source ("Facebook form lead (<page>)") when it carries one, else the ad account\'s page label',
    value: (r) => r.page?.toLowerCase() ?? null,
    dir: "asc",
    cell: (r) => (
      <span className="note" title={r.pageFrom === "source" ? "From the contacts' GHL source" : r.pageFrom === "account" ? "The ad account's page (config/marketing.json)" : undefined}>
        {r.page ?? "—"}
        {r.pageFrom === "account" ? <span className="note"> · account</span> : null}
      </span>
    ),
  },
  status: { id: "status", label: "Status", title: "Meta's effective status", value: (r) => r.status, dir: "asc", cell: (r) => <span className="note">{r.status ?? "—"}</span> },
  budget: {
    id: "budget",
    label: "Budget",
    title: "The budget of the level that owns it: the ad set, or the campaign when the campaign holds the budget (CBO). An ad row shows its owner's budget, marked ad set / campaign",
    value: (r) => r.budget,
    dir: "asc",
    cell: (r) => (
      <span className="note">
        {r.budget ?? "—"}
        {r.budget && r.level === "ad" && r.budgetOwner ? <span className="note"> · {r.budgetOwner === "adset" ? "ad set" : "campaign"}</span> : null}
      </span>
    ),
  },
  days: { id: "days", label: "Days", title: "Days since Meta's created time", num: true, value: (r) => r.daysRunning, dir: "desc", cell: (r) => num(r.daysRunning) },
  spend: { id: "spend", label: "Spend", title: "The Meta object's own spend over the range's days", num: true, value: (r) => r.spend, dir: "desc", cell: (r) => (r.spend === null ? "—" : usd(r.spend)) },
  metaLeads: { id: "metaLeads", label: "Meta leads", title: "Meta's own lead results for the object", num: true, value: (r) => r.metaLeads, dir: "desc", cell: (r) => num(r.metaLeads) },
  leads: { id: "leads", label: "GHL leads", title: "GHL contacts created in the range that carry this id", num: true, value: (r) => r.leads, dir: "desc", cell: (r) => n(r.leads) },
  match: {
    id: "match",
    label: "Match",
    title: "GHL leads ÷ Meta leads; under the cutoff = tracking gap",
    num: true,
    value: (r) => r.matchRate,
    dir: "asc",
    cell: (r) => <span className={r.trackingGap ? "mkt-gap" : undefined}>{pctOf(r.matchRate)}</span>,
  },
  types: {
    id: "types",
    label: "Army / Vet / ?",
    title: "GHL leads by type: the pipeline of the contact's most recently updated opportunity, tags only when it has none",
    num: true,
    value: (r) => r.veteran,
    dir: "desc",
    cell: (r) => (
      <span className="note">
        {n(r.army)} / {n(r.veteran)} / {n(r.unknown)}
      </span>
    ),
  },
  appts: { id: "appts", label: "Appts", title: "Appointments booked for these leads (not deleted), any status", num: true, value: (r) => r.appointments, dir: "desc", cell: (r) => n(r.appointments) },
  held: { id: "held", label: "Held", title: "Appointments marked showed", num: true, value: (r) => r.held, dir: "desc", cell: (r) => n(r.held) },
  leadAppt: { id: "leadAppt", label: "Lead → appt", title: "Appointments booked ÷ leads", num: true, value: (r) => rate(r.appointments, r.leads), dir: "desc", cell: (r) => pct(r.appointments, r.leads) },
  leadSub: { id: "leadSub", label: "Lead → sub", title: "Submissions ÷ leads", num: true, value: (r) => rate(r.submissions, r.leads), dir: "desc", cell: (r) => pct(r.submissions, r.leads) },
  subs: { id: "subs", label: "Subs", title: "Submission ledger entries in the range whose contact carries this id", num: true, value: (r) => r.submissions, dir: "desc", cell: (r) => <b>{n(r.submissions)}</b> },
  won: {
    id: "won",
    label: "Won (A / V / ?)",
    title: "Opportunities that became won in the range whose contact carries this id (a count, never a value), by lead type",
    num: true,
    value: (r) => r.won,
    dir: "desc",
    cell: (r) => (
      <>
        <b>{n(r.won)}</b>{" "}
        <span className="note">
          ({n(r.wonArmy)} / {n(r.wonVeteran)} / {n(r.wonUnknown)})
        </span>
      </>
    ),
  },
  lost: { id: "lost", label: "Lost", title: "Leads whose live opportunity has status lost", num: true, value: (r) => r.lost, dir: "desc", cell: (r) => n(r.lost) },
  lostRate: { id: "lostRate", label: "Lost rate", title: "Lost ÷ leads", num: true, value: (r) => rate(r.lost, r.leads), dir: "desc", cell: (r) => pct(r.lost, r.leads) },
  cps: {
    id: "cps",
    label: "Cost / sub",
    title: "Spend ÷ submissions; coloured against the target (or provisional threshold) in force for the account",
    num: true,
    value: (r) => r.cps,
    dir: "asc",
    cell: (r) => (
      <span className={r.vsTarget === "under" ? "mkt-under" : r.vsTarget === "over" ? "mkt-over" : undefined} title={r.vsTarget ? `${r.vsTarget === "under" ? "At or under" : "Over"} the account's cost-per-submission threshold` : undefined}>
        {money(r.cps)}
      </span>
    ),
  },
  cpw: { id: "cpw", label: "Cost / won (range)", title: "The range's spend ÷ the wons landed in the range; the headline figure is the trailing column", num: true, value: (r) => r.cpw, dir: "asc", cell: (r) => money(r.cpw) },
  ngt: { id: "ngt", label: "NGT earned", title: "Veteran won in the range × the funder's earnings per Veteran won (config/marketing-business.json)", num: true, value: (r) => r.ngtEarnings ?? null, dir: "desc", cell: (r) => money(r.ngtEarnings) },
  revenue: { id: "revenue", label: "Revenue", title: "Won × the enrollment value by type (unknown-type wons earn nothing here)", num: true, value: (r) => r.revenue, dir: "desc", cell: (r) => money(r.revenue) },
  roas: { id: "roas", label: "ROAS", title: "Revenue ÷ spend", num: true, value: (r) => r.roas, dir: "desc", cell: (r) => ratio(r.roas) },
  cohortSubs: { id: "cohortSubs", label: "Subs to date", title: "Submissions to date by the leads created in the range", num: true, value: (r) => r.cohortSubmissions ?? 0, dir: "desc", cell: (r) => <b>{n(r.cohortSubmissions ?? 0)}</b> },
  cohortWon: {
    id: "cohortWon",
    label: "Won to date (A / V / ?)",
    title: "Wons to date by the leads created in the range, by lead type",
    num: true,
    value: (r) => r.cohortWon ?? 0,
    dir: "desc",
    cell: (r) => (
      <>
        <b>{n(r.cohortWon ?? 0)}</b>{" "}
        <span className="note">
          ({n(r.cohortWonArmy ?? 0)} / {n(r.cohortWonVeteran ?? 0)} / {n(r.cohortWonUnknown ?? 0)})
        </span>
      </>
    ),
  },
  cohortCps: { id: "cohortCps", label: "Cost / sub (cohort)", title: "The range's spend ÷ the cohort's submissions to date", num: true, value: (r) => r.cps, dir: "asc", cell: (r) => money(r.cps) },
  cohortCpw: { id: "cohortCpw", label: "Cost / won (cohort)", title: "The range's spend ÷ the cohort's wons to date", num: true, value: (r) => r.cpw, dir: "asc", cell: (r) => money(r.cpw) },
  cpwTrailing: {
    id: "cpwTrailing",
    label: "Cost / won (trailing 90d)",
    title: "The headline cost per won: the object's spend ÷ its wons over the trailing window ending today; coloured against the cost-per-won threshold for its majority lead type",
    num: true,
    value: (r) => r.cpwTrailing ?? null,
    dir: "asc",
    cell: (r) => (
      <span
        className={r.vsCpwTarget === "under" ? "mkt-under" : r.vsCpwTarget === "over" ? "mkt-over" : undefined}
        title={
          r.trailingSpend !== null && r.trailingSpend !== undefined
            ? `${usd(r.trailingSpend)} over ${n(r.trailingWon ?? 0)} won in the trailing window${r.cpwTarget !== null && r.cpwTarget !== undefined ? ` · ${r.vsCpwTarget === "under" ? "at or under" : "over"} the ${r.majorityType ?? ""} cost-per-won threshold of ${usd(r.cpwTarget)}` : ""}`
            : undefined
        }
      >
        {money(r.cpwTrailing)}
      </span>
    ),
  },
  perK: { id: "perK", label: "Subs / $1k", title: "Submissions per $1,000 of spend; only for ads younger than the new-ad limit", num: true, value: (r) => r.subsPerThousand ?? null, dir: "desc", cell: (r) => dec(r.subsPerThousand, 2) },
  spendWindow: { id: "spendWindow", label: "Spend (window)", title: "Spend over the last window", num: true, value: (r) => r.spendWindow ?? 0, dir: "desc", cell: (r) => money(r.spendWindow ?? 0) },
  freq: { id: "freq", label: "Frequency", title: "Impressions per person reached over the window (Meta)", num: true, value: (r) => r.frequency ?? null, dir: "desc", cell: (r) => dec(r.frequency, 2) },
  ctr: { id: "ctr", label: "CTR", title: "Clicks ÷ impressions over the window", num: true, value: (r) => r.ctr ?? null, dir: "desc", cell: (r) => (r.ctr === null || r.ctr === undefined ? "—" : `${r.ctr.toFixed(2)}%`) },
  ctrPrior: { id: "ctrPrior", label: "CTR (prior)", title: "CTR over the window before", num: true, value: (r) => r.ctrPrior ?? null, dir: "desc", cell: (r) => (r.ctrPrior === null || r.ctrPrior === undefined ? "—" : `${r.ctrPrior.toFixed(2)}%`) },
  cpm: { id: "cpm", label: "CPM", title: "Spend per 1,000 impressions over the window", num: true, value: (r) => r.cpm ?? null, dir: "asc", cell: (r) => money2(r.cpm) },
  cpsWindow: { id: "cpsWindow", label: "Cost / sub (window)", title: "Spend ÷ submissions over the last window", num: true, value: (r) => r.cpsWindow ?? null, dir: "asc", cell: (r) => money(r.cpsWindow) },
  cpsPrior: { id: "cpsPrior", label: "Cost / sub (prior)", title: "Spend ÷ submissions over the window before", num: true, value: (r) => r.cpsPrior ?? null, dir: "asc", cell: (r) => money(r.cpsPrior) },
};

/** The shared column set of By ad, Active ads and Enrollments by ad (one order, one meaning). */
const COMMON: ColId[] = ["name", "id", "start", "adset", "campaign", "page", "status", "budget", "days", "spend", "metaLeads", "leads", "match", "types", "subs", "won", "cpwTrailing", "cps", "cpw", "revenue", "roas", "ngt"];

const PRESETS: Record<AdTablePreset, { cols: ColId[]; sort: { key: ColId; dir: "asc" | "desc" }; hint: string }> = {
  byad: { cols: COMMON, sort: { key: "subs", dir: "desc" }, hint: "default: submissions, highest first" },
  active: { cols: COMMON, sort: { key: "cpwTrailing", dir: "asc" }, hint: "default: trailing cost per won, cheapest first" },
  enrollments: { cols: COMMON, sort: { key: "won", dir: "desc" }, hint: "default: most wons first" },
  funnel: { cols: ["name", "id", "start", "page", "status", "spend", "leads", "match", "types", "appts", "held", "leadAppt", "subs", "leadSub", "won", "lost", "lostRate", "cps", "cpw"], sort: { key: "leads", dir: "desc" }, hint: "default: most leads first" },
  cohort: { cols: ["name", "id", "start", "page", "status", "days", "spend", "leads", "types", "cohortSubs", "cohortWon", "cohortCps", "cohortCpw", "cpwTrailing", "perK"], sort: { key: "cohortSubs", dir: "desc" }, hint: "default: most submissions to date first" },
  fatigue: { cols: ["name", "id", "start", "page", "status", "spendWindow", "freq", "ctr", "ctrPrior", "cpm", "cpsWindow", "cpsPrior"], sort: { key: "spendWindow", dir: "desc" }, hint: "default: fatigued ads first, then spend" },
};

const VIEW_LABEL: Record<ViewLevel, string> = { ad: "Ad", adset: "Ad set", campaign: "Campaign" };
const TOP = 25;

export interface AdTableProps {
  preset: AdTablePreset;
  /** The rows; for the By ad preset pass `views` instead and the toggle picks the grouping. */
  rows?: AdTableRow[];
  views?: Record<ViewLevel, AdTableRow[]>;
  rangeLabel: string;
  /** data-mkt-<prefix>-… hook names on the wrapper and the totals row ("byad", "active", "enroll", "funnel", "cohort", "fatigue"). */
  hookPrefix: string;
  /** Extra attributes for the wrapper (reconcile hooks). */
  hooks?: Record<string, string | number>;
  /** Rows with their own spend under this amount fold into one "small tests" row. */
  smallTestSpend: number;
  /** Text right of the header. */
  headNote?: ReactNode;
  emptyText?: string;
  notes?: ReactNode[];
}

export default function AdTable({ preset, rows: rowsProp, views, rangeLabel, hookPrefix, hooks, smallTestSpend, headNote, emptyText, notes }: AdTableProps) {
  const [view, setView] = useState<ViewLevel>("ad");
  const def = PRESETS[preset];
  const [sort, setSort] = useState<{ key: ColId; dir: "asc" | "desc" }>(def.sort);
  const [expanded, setExpanded] = useState(false);
  const [smallOpen, setSmallOpen] = useState(false);
  const source = useMemo(() => (views ? views[view] : (rowsProp ?? [])), [views, view, rowsProp]);
  const cols = useMemo(() => {
    const list = def.cols.filter((c) => {
      if (c === "adset") return view === "ad";
      if (c === "campaign") return view !== "campaign";
      return true;
    });
    return list.map((c) => COLS[c]);
  }, [def, view]);
  const { kept, small } = useMemo(() => collapseSmallTests(source, smallTestSpend), [source, smallTestSpend]);
  const sorted = useMemo(() => {
    const col = COLS[sort.key];
    const cmp = (a: AdTableRow, b: AdTableRow) => {
      // Fatigue: fatigued ads first whatever the sort.
      if (preset === "fatigue" && Boolean(a.fatigue) !== Boolean(b.fatigue)) return a.fatigue ? -1 : 1;
      const va = col.value(a);
      const vb = col.value(b);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
      return sort.dir === "asc" ? c : -c;
    };
    return { kept: [...kept].sort(cmp), small: [...small].sort(cmp) };
  }, [kept, small, sort, preset]);
  const smallRow = useMemo(() => (small.length ? sumRows(small, `small:${preset}`, `Small tests · ${n(small.length)} ${small.length === 1 ? "row" : "rows"} under ${usd(smallTestSpend)} spend`) : null), [small, preset, smallTestSpend]);
  const totals = useMemo(() => sumRows(source, `total:${preset}`, "All rows"), [source, preset]);
  const click = (k: ColId) => setSort((s) => (s.key === k ? { key: k, dir: s.dir === "asc" ? "desc" : "asc" } : { key: k, dir: COLS[k].dir }));
  const ctx: CellCtx = { view, preset };
  const thumbs = view === "ad";
  const span = cols.length + (thumbs ? 1 : 0);
  const prefix = `data-mkt-${hookPrefix}`;
  const wrapperHooks: Record<string, string | number> = { [`${prefix}-rows`]: source.length, [`${prefix}-view`]: view, ...(hooks ?? {}) };
  const totalHooks: Record<string, string | number> = { [`${prefix}-spend`]: (totals.spend ?? 0).toFixed(2), [`${prefix}-leads`]: totals.leads, [`${prefix}-subs`]: totals.submissions, [`${prefix}-won`]: totals.won };

  const renderRow = (r: AdTableRow, hidden: boolean, extraClass?: string) => (
    <tr
      key={r.key}
      hidden={hidden || undefined}
      className={[r.flagged ? "mkt-flagged" : r.best ? "mkt-best" : "", r.level === "group" ? "mkt-byad-fallback" : "", r.fatigue && preset === "fatigue" ? "mkt-fatigued" : "", extraClass ?? ""].filter(Boolean).join(" ") || undefined}
      data-ad-row={r.key}
      data-ad-id={r.id ?? ""}
      data-ad-leads={r.leads}
      data-ad-army={r.army}
      data-ad-vet={r.veteran}
      data-ad-unknown={r.unknown}
      data-ad-subs={r.submissions}
      data-ad-won={r.won}
      data-ad-meta-leads={r.metaLeads ?? ""}
      data-ad-spend={r.spend === null ? "" : r.spend.toFixed(2)}
    >
      {thumbs ? (
        <td className="mkt-thumb-col">
          {r.thumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={r.thumbnail} alt="" width={48} height={48} className="mkt-thumb" loading="lazy" referrerPolicy="no-referrer" />
          ) : (
            <span className="mkt-thumb mkt-thumb-none" title={r.level === "ad" && r.known ? "Meta supplied no thumbnail for this creative" : "Not a single ad"} />
          )}
        </td>
      ) : null}
      {cols.map((c) => (
        <td key={c.id} className={c.num ? "num" : c.id === "name" ? "rep-name" : undefined}>
          {c.cell(r, ctx)}
        </td>
      ))}
    </tr>
  );

  const visibleKept = expanded ? sorted.kept : sorted.kept.slice(0, TOP);
  return (
    <div className={`mkt-adtable mkt-adtable-${preset}`} {...wrapperHooks}>
      <div className="tp-chart-head">
        {views ? (
          <div className="tp-toggle" role="tablist" aria-label="Group by">
            {(["ad", "adset", "campaign"] as ViewLevel[]).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? "active" : undefined} onClick={() => setView(v)}>
                By {VIEW_LABEL[v].toLowerCase()} <span className="note">({n(views[v].length)})</span>
              </button>
            ))}
          </div>
        ) : (
          <span className="note">
            {n(source.length)} row{source.length === 1 ? "" : "s"} · {rangeLabel}
          </span>
        )}
        <span className="note">
          {views ? `${rangeLabel} · ` : ""}click a heading to sort · {def.hint}
          {headNote ? <> · {headNote}</> : null}
        </span>
      </div>
      <div className="scroll">
        <table className={`rep-table mkt-table mkt-adtable-table`}>
          <thead>
            <tr>
              {thumbs ? <th className="mkt-thumb-col">Creative</th> : null}
              {cols.map((c) => (
                <th key={c.id} className={`${c.num ? "num " : ""}mkt-sort${sort.key === c.id ? ` is-${sort.dir}` : ""}`} title={c.title}>
                  <button type="button" onClick={() => click(c.id)}>
                    {c.label}
                    <span className="mkt-sort-arrow" aria-hidden="true">
                      {sort.key === c.id ? (sort.dir === "asc" ? "▲" : "▼") : ""}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {source.length === 0 ? (
              <tr>
                <td colSpan={span} className="note">
                  {emptyText ?? "No ad with spend or a contact in this range."}
                </td>
              </tr>
            ) : null}
            {sorted.kept.map((r, i) => renderRow(r, i >= visibleKept.length))}
            {smallRow ? (
              <tr key={smallRow.key} className="mkt-small-tests" data-mkt-small-tests={small.length}>
                {thumbs ? <td className="mkt-thumb-col"></td> : null}
                {cols.map((c) => (
                  <td key={c.id} className={c.num ? "num" : c.id === "name" ? "rep-name" : undefined}>
                    {c.id === "name" ? (
                      <>
                        <b>{smallRow.name}</b>{" "}
                        <button type="button" className="kpi-details-btn mkt-small-btn" onClick={() => setSmallOpen((v) => !v)} aria-expanded={smallOpen}>
                          {smallOpen ? "Hide them" : "Show them"}
                        </button>
                      </>
                    ) : c.id === "id" || c.id === "start" || c.id === "adset" || c.id === "campaign" || c.id === "page" || c.id === "status" || c.id === "budget" || c.id === "days" ? (
                      <span className="note">—</span>
                    ) : (
                      c.cell(smallRow, ctx)
                    )}
                  </td>
                ))}
              </tr>
            ) : null}
            {sorted.small.map((r) => renderRow(r, !smallOpen, "mkt-small-row"))}
            {source.length ? (
              <tr className="rep-total" {...totalHooks}>
                {thumbs ? <td className="mkt-thumb-col"></td> : null}
                {cols.map((c) => (
                  <td key={c.id} className={c.num ? "num" : c.id === "name" ? "rep-name" : undefined}>
                    {c.id === "name" ? <b>All rows</b> : c.id === "id" || c.id === "start" || c.id === "adset" || c.id === "campaign" || c.id === "page" || c.id === "status" || c.id === "budget" || c.id === "days" ? "" : c.cell(totals, ctx)}
                  </td>
                ))}
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {sorted.kept.length > TOP ? (
        <div className="tbl-collapsible-bar">
          <span className="note">{expanded ? `All ${n(sorted.kept.length)} rows shown` : `Top ${TOP} of ${n(sorted.kept.length)} rows by the sort${small.length ? `, plus the small tests row` : ""}`}</span>
          <button type="button" className="kpi-details-btn" onClick={() => setExpanded((v) => !v)}>
            {expanded ? `Show top ${TOP}` : "Show all"}
          </button>
        </div>
      ) : null}
      {notes?.length ? (
        <div className="kpi-notes">
          {notes.map((t, i) => (
            <p key={i} className="note">
              {t}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
