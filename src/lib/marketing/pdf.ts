// The Marketing page's PDF exports (owner request 2026-12-16; docs/DECISIONS.md
// #108), drawn with src/lib/pdf/doc.ts in the dashboard's dark theme or the
// white print theme (decision #109: theme = "dark" | "light").
//   renderMarketingPdf  — the account cards, the active ads, the enrollments by
//                         ad and the NGT section for one date range (landscape).
//   renderNgtMonthPdf   — the NGT section for one month only; no Army detail
//                         beyond the split total (portrait).
// Won is a count and revenue = won x the enrollment value in
// config/marketing-business.json; the value GHL carries on the opportunity appears nowhere here.

import { LETTER_LANDSCAPE, LETTER_PORTRAIT } from "@/lib/pdf/core";
import { Doc, table, type Col, type PdfTheme } from "@/lib/pdf/doc";
import type { AccountCard, ActiveAds, EnrollmentAdRow, NgtData, NgtMonth, SplitCards } from "@/lib/marketing/outcomes";
import type { SideFigures, SideMetrics } from "@/lib/marketing/split";

const usd = (v: number | null, digits = 0) => (v === null ? "—" : v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits }));
const n = (v: number) => v.toLocaleString("en-US");
const ratio = (v: number | null) => (v === null ? "—" : `${v.toFixed(2)}×`);
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

// ---- the account cards ------------------------------------------------------------------------------

function sideRows(card: AccountCard, value: Record<"army" | "veteran", number>): { cells: string[]; bold?: boolean }[] {
  const s = card.split;
  const p = card.prev;
  const m = card.metrics;
  const pm = card.prevMetrics;
  const row = (label: string, f: (x: SideFigures) => string, metric?: (k: keyof SideMetrics) => [string, string, string, string]) => {
    if (metric) {
      const [a, v, t, prev] = metric("cps");
      return { cells: [label, a, v, "—", t, prev] };
    }
    return { cells: [label, f(s.army), f(s.veteran), f(s.unattributed), f(s.total), f(p.total)] };
  };
  const met = (k: keyof SideMetrics, fmt: (v: number | null) => string) => ({ cells: [k === "cpl" ? "Cost / lead" : k === "cps" ? "Cost / submission" : k === "cpw" ? "Cost / won" : "ROAS", fmt(m.army[k]), fmt(m.veteran[k]), "—", fmt(m.total[k]), fmt(pm.total[k])] });
  return [
    { cells: ["Spend", usd(s.army.spend), usd(s.veteran.spend), usd(s.unattributed.spend), usd(s.total.spend), usd(p.total.spend)], bold: true },
    row("Leads", (x) => n(x.leads)),
    row("Submissions", (x) => n(x.submissions)),
    row("Won", (x) => n(x.won)),
    row("Lost", (x) => n(x.lost)),
    met("cps", (v) => usd(v)),
    met("cpw", (v) => usd(v)),
    { cells: ["Revenue", usd(s.army.revenue), usd(s.veteran.revenue), "—", usd(s.total.revenue), usd(p.total.revenue)] },
    met("roas", ratio),
    { cells: ["Per won", usd(value.army), usd(value.veteran), "—", "", ""] },
  ];
}

function accountCard(d: Doc, x: number, w: number, card: AccountCard, value: Record<"army" | "veteran", number>): number {
  const rows = sideRows(card, value);
  const rowH = 12;
  const h = 26 + (rows.length + 1) * rowH + 14;
  const top = d.y;
  d.page.fill(x, top - h, w, h, d.t.card);
  d.page.stroke(x, top - h, w, h, d.t.border, 0.6);
  d.page.text(x + 10, top - 14, card.label, 10, d.t.ink, { bold: true, maxWidth: w - 120 });
  d.page.text(x + w - 10, top - 14, `${n(card.adsWithSpend)} ad${card.adsWithSpend === 1 ? "" : "s"} with spend`, 7.5, d.t.muted, { align: "right" });
  const metricW = 96;
  const colW = (w - 20 - metricW) / 5;
  const cols: Col[] = [{ label: "", w: metricW }, { label: "Army", w: colW, align: "right" }, { label: "Veteran", w: colW, align: "right" }, { label: "Unattrib.", w: colW, align: "right" }, { label: "Total", w: colW, align: "right" }, { label: "Prior total", w: colW, align: "right" }];
  const saveY = d.y;
  d.y = top - 30;
  // Header
  let cx = x + 10;
  for (const c of cols) {
    d.page.text(c.align === "right" ? cx + c.w - 2 : cx, d.y, c.label, 7.5, d.t.secondary, { bold: true, align: c.align === "right" ? "right" : "left" });
    cx += c.w;
  }
  d.y -= rowH;
  for (const r of rows) {
    cx = x + 10;
    r.cells.forEach((cell, i) => {
      const c = cols[i];
      d.page.text(c.align === "right" ? cx + c.w - 2 : cx, d.y, cell, 7.8, i === 0 ? d.t.secondary : d.t.body, { bold: r.bold ?? false, align: c.align === "right" ? "right" : "left", maxWidth: c.w - 2 });
      cx += c.w;
    });
    d.page.line(x + 10, d.y - 3.5, x + w - 10, d.y - 3.5, d.t.border, 0.3);
    d.y -= rowH;
  }
  d.y = saveY;
  return h;
}

export interface MarketingPdfInput {
  rangeLabel: string;
  rangeText: string;
  prevText: string;
  generatedAt: string;
  metaAsOf: string | null;
  cards: SplitCards;
  active: ActiveAds;
  enrollments: { rows: EnrollmentAdRow[]; totalWon: number; coarseWon: number; outsideWon: number };
  ngt: NgtData;
  theme?: PdfTheme;
}

function budgetText(r: ActiveAds["rows"][number]): string {
  if (r.dailyBudget !== null) return `${usd(r.dailyBudget)}/day${r.budgetFrom === "campaign" ? " (camp.)" : ""}`;
  if (r.lifetimeBudget !== null) return `${usd(r.lifetimeBudget)} life${r.budgetFrom === "campaign" ? " (camp.)" : ""}`;
  return "—";
}

function ngtMonthRows(months: NgtMonth[]): { cells: string[] }[] {
  return months.map((m) => {
    const t = m.split;
    return { cells: [`${m.label}${m.partial ? " (partial)" : ""}`, usd(t.total.spend), pct(t.total.spend > 0 ? t.veteran.spend / t.total.spend : null), usd(t.veteran.spend), n(t.veteran.leads), n(t.veteran.submissions), n(t.veteran.won), usd(m.metrics.veteran.cpw), usd(t.army.spend + t.unattributed.spend)] };
  });
}

const NGT_COLS: Col[] = [
  { label: "Month", w: 86 },
  { label: "Spend funded", w: 70, align: "right" },
  { label: "Veteran share", w: 66, align: "right" },
  { label: "Veteran spend", w: 72, align: "right" },
  { label: "Vet leads", w: 56, align: "right" },
  { label: "Vet subs", w: 56, align: "right" },
  { label: "Vet won", w: 50, align: "right" },
  { label: "Cost / vet won", w: 76, align: "right" },
  { label: "Not NGT-earning", w: 84, align: "right" },
];

function ngtSection(d: Doc, ngt: NgtData, withMonths: boolean): void {
  d.kicker(`${ngt.name} · funder since ${ngt.sinceLabel}`);
  d.title(`${ngt.name}: spend funded and what the Veteran side produced`, 13);
  const t = ngt.total;
  const tiles: [string, string, string][] = [
    ["Total spend funded", usd(t.total.spend), `${ngt.sinceLabel} to today · ${ngt.covers}`],
    ["Veteran share of spend", `${pct(ngt.veteranShare)} · ${usd(t.veteran.spend)}`, "by lead outcome share"],
    ["Veteran leads", n(t.veteran.leads), `${n(t.veteran.submissions)} submissions · ${n(t.veteran.won)} won`],
    ["Cost per Veteran won", usd(ngt.metrics.veteran.cpw), `Veteran revenue ${usd(t.veteran.revenue)} at ${usd(ngt.value.veteran)} per won`],
    ["Not NGT-earning", usd(ngt.notEarningSpend), `Army ${usd(t.army.spend)} + unattributed ${usd(t.unattributed.spend)}`],
  ];
  const tw = (d.width - 4 * 8) / 5;
  d.ensure(60);
  tiles.forEach((tile, i) => {
    const x = d.left + i * (tw + 8);
    d.page.fill(x, d.y - 46, tw, 52, d.t.card);
    d.page.stroke(x, d.y - 46, tw, 52, d.t.border, 0.6);
    d.page.text(x + 8, d.y - 6, tile[0].toUpperCase(), 6.5, d.t.muted, { bold: true, maxWidth: tw - 16 });
    d.page.text(x + 8, d.y - 24, tile[1], 13, d.t.ink, { bold: true, maxWidth: tw - 16 });
    d.page.text(x + 8, d.y - 38, tile[2], 6.8, d.t.secondary, { maxWidth: tw - 16 });
  });
  d.y -= 62;
  if (withMonths) {
    table(d, d.left, NGT_COLS, ngtMonthRows(ngt.months), { totalRow: ["Total", usd(t.total.spend), pct(ngt.veteranShare), usd(t.veteran.spend), n(t.veteran.leads), n(t.veteran.submissions), n(t.veteran.won), usd(ngt.metrics.veteran.cpw), usd(ngt.notEarningSpend)] });
  }
  d.para(`Spend funded = every connected ad account's ad-level spend from ${ngt.sinceLabel} (Meta's day, the account's timezone). Each ad's spend is split by the share of its GHL leads tagged veteran, army or neither; the Veteran share is that split summed. Veteran leads, submissions and won are GHL's own counts for contacts tagged veteran that came from a Meta ad (AD ID on the contact). Not NGT-earning = the Army share plus the unattributed share (unknown-type leads and ads with spend but no lead). Revenue is won x ${usd(ngt.value.veteran)}, the amount VCN earns per Veteran enrollment; nothing here is the dollar value GHL carries on the opportunity.`, 7.5, d.t.muted);
}

/** The full Marketing report for a range (landscape Letter). */
export function renderMarketingPdf(input: MarketingPdfInput): Buffer {
  const d = new Doc(LETTER_LANDSCAPE, { title: `VCN · Marketing (Meta ads) · ${input.rangeLabel}`, right: `Generated ${input.generatedAt} · Meta data as of ${input.metaAsOf ?? "no sync yet"}` }, input.theme ?? "dark");
  d.kicker("Marketing · Meta ads · read-only");
  d.title(`Army vs Veteran by lead outcome share · ${input.rangeText}`, 16);
  d.para(`Compared with ${input.prevText} (the "Prior total" column). Each ad's spend is split in the proportion of its GHL leads tagged army, veteran or neither (the unknown leads' share and ads with no lead are "unattributed"); accounts and All accounts are sums of their ads. Leads = contacts created in the range carrying the ad's AD ID; submissions and won = events in the range for such contacts; lost = those leads whose live opportunity is lost. Revenue = won x the enrollment value (Army ${usd(input.cards.value.army)}, Veteran ${usd(input.cards.value.veteran)}); ROAS = revenue / spend. Won is a count; the dollar value GHL carries on the opportunity appears nowhere in this report.`, 8, d.t.secondary);
  // Cards, two per row
  const cards = [...input.cards.accounts, input.cards.all];
  const gap = 10;
  const cw = (d.width - gap) / 2;
  for (let i = 0; i < cards.length; i += 2) {
    const rows = sideRows(cards[i], input.cards.value).length;
    const h = 26 + (rows + 1) * 12 + 14;
    d.ensure(h + 8);
    const top = d.y;
    accountCard(d, d.left, cw, cards[i], input.cards.value);
    if (cards[i + 1]) {
      d.y = top;
      accountCard(d, d.left + cw + gap, cw, cards[i + 1], input.cards.value);
    }
    d.y = top - h - 8;
  }
  const o = input.cards.outside;
  d.para(`Outside the cards: ${n(o.leads)} leads, ${n(o.submissions)} submissions and ${n(o.won)} won in the range carry no Meta ad id (tag or source only${o.unknownIds ? `, or ids Meta never sent: ${n(o.unknownIds)}` : ""}); they are in the funnel on the Marketing page but take no share of spend. ${n(input.cards.coverage.taggedBoth)} lead${input.cards.coverage.taggedBoth === 1 ? "" : "s"} tagged both army and veteran counted as unknown.`, 7.5, d.t.muted);

  // Active ads
  d.newPage();
  d.kicker("Active ads");
  d.title(`Ads Meta reports as ACTIVE · ${input.rangeText} · cheapest submission first`, 13);
  const cols: Col[] = [
    { label: "Ad", w: 140 },
    { label: "Ad set", w: 80 },
    { label: "Campaign", w: 80 },
    { label: "Account", w: 70 },
    { label: "Budget", w: 62 },
    { label: "Days", w: 30, align: "right" },
    { label: "Spend", w: 48, align: "right" },
    { label: "Leads A/V/?", w: 54, align: "right" },
    { label: "Subs", w: 30, align: "right" },
    { label: "Won", w: 30, align: "right" },
    { label: "Cost/sub", w: 48, align: "right" },
    { label: "Cost/won", w: 48, align: "right" },
  ];
  const rows = input.active.rows.map((r) => ({
    cells: [`${r.best ? `#${r.best} ` : ""}${r.flagged ? "! " : ""}${r.name}`, r.adsetName ?? "—", r.campaignName ?? "—", r.accountLabel, budgetText(r), r.daysRunning === null ? "—" : n(r.daysRunning), usd(r.spend), `${n(r.army)}/${n(r.veteran)}/${n(r.unknown)}`, n(r.submissions), n(r.won), usd(r.cps), usd(r.cpw)],
    color: r.flagged ? d.t.warn : d.t.body,
    bold: Boolean(r.best),
    marker: r.best ? d.t.good : r.flagged ? d.t.warn : undefined,
  }));
  table(d, d.left, cols, rows, { fontSize: 7.5, rowH: 12.5 });
  const flagged = input.active.rows.filter((r) => r.flagged);
  d.para(`#1–#3 = the three cheapest submissions among active ads with a submission. "!" = spend above twice the account's average cost per submission with no submission: ${flagged.length ? flagged.map((r) => `${r.name} (${usd(r.spend)}, ${r.accountLabel})`).join("; ") : "none"}. Account averages: ${input.active.accountAvgCps.map((a) => `${a.label} ${a.avgCps === null ? "no submission" : usd(a.avgCps)}`).join(" · ")}. Budget is the ad set's (or the campaign's when the campaign holds it); days = since Meta's created time for the ad.`, 7.5, d.t.muted);

  // Enrollments by ad
  d.kicker("Enrollments by ad");
  d.title(`Every ad that produced a won in the range · ${input.rangeText}`, 13);
  const ecols: Col[] = [
    { label: "Ad", w: 160 },
    { label: "Ad set", w: 90 },
    { label: "Campaign", w: 100 },
    { label: "Account", w: 90 },
    { label: "Spend", w: 60, align: "right" },
    { label: "Won A/V/?", w: 60, align: "right" },
    { label: "Cost/won", w: 60, align: "right" },
    { label: "Revenue", w: 60, align: "right" },
    { label: "ROAS", w: 40, align: "right" },
  ];
  const erows = input.enrollments.rows.map((r) => ({ cells: [r.name, r.adsetName ?? "—", r.campaignName ?? "—", r.accountLabel, usd(r.spend), `${n(r.won)} (${n(r.wonArmy)}/${n(r.wonVeteran)}/${n(r.wonUnknown)})`, usd(r.cpw), usd(r.revenue), ratio(r.roas)] }));
  const et = input.enrollments.rows.reduce((s, r) => ({ spend: s.spend + r.spend, won: s.won + r.won, revenue: s.revenue + r.revenue }), { spend: 0, won: 0, revenue: 0 });
  table(d, d.left, ecols, erows, { fontSize: 7.5, rowH: 12.5, totalRow: ["All ads with a won", "", "", "", usd(et.spend), n(et.won), usd(et.won > 0 && et.spend > 0 ? et.spend / et.won : null), usd(et.revenue), ratio(et.spend > 0 ? et.revenue / et.spend : null)] });
  d.para(`${n(input.enrollments.totalWon)} won in the range in all: ${n(et.won)} from these ads, ${n(input.enrollments.coarseWon)} from contacts known only to an ad set or campaign, ${n(input.enrollments.outsideWon)} with no Meta id. Won A/V/? = Army / Veteran / unknown type; an unknown-type won earns no revenue here.`, 7.5, d.t.muted);

  // NGT
  d.newPage();
  ngtSection(d, input.ngt, true);
  return d.finish();
}

/** The NGT section for one month (portrait Letter): Veteran figures and the not-earning total, no Army detail. */
export function renderNgtMonthPdf(input: { month: NgtMonth; ngt: Pick<NgtData, "name" | "sinceLabel" | "covers" | "value">; generatedAt: string; metaAsOf: string | null; theme?: PdfTheme }): Buffer {
  const m = input.month;
  const t = m.split;
  const d = new Doc(LETTER_PORTRAIT, { title: `VCN · ${input.ngt.name} monthly · ${m.label}`, right: `Generated ${input.generatedAt} · Meta data as of ${input.metaAsOf ?? "no sync yet"}` }, input.theme ?? "light");
  d.kicker(`${input.ngt.name} · funder since ${input.ngt.sinceLabel} · ${input.ngt.covers}`);
  d.title(`${m.label}${m.partial ? ` (${m.since} to ${m.until})` : ""}`, 18);
  const tiles: [string, string, string][] = [
    ["Spend funded", usd(t.total.spend), `${m.since} to ${m.until}, every connected ad account`],
    ["Veteran share of spend", `${pct(t.total.spend > 0 ? t.veteran.spend / t.total.spend : null)}`, `${usd(t.veteran.spend)} by lead outcome share`],
    ["Veteran leads", n(t.veteran.leads), "contacts tagged veteran from a Meta ad"],
    ["Veteran submissions", n(t.veteran.submissions), `cost per submission ${usd(m.metrics.veteran.cps)}`],
    ["Veteran won", n(t.veteran.won), `cost per Veteran won ${usd(m.metrics.veteran.cpw)}`],
    ["Not NGT-earning", usd(t.army.spend + t.unattributed.spend), "the rest of the spend (split total)"],
  ];
  const tw = (d.width - 2 * 10) / 3;
  tiles.forEach((tile, i) => {
    const col = i % 3;
    if (col === 0) d.ensure(70);
    const x = d.left + col * (tw + 10);
    d.page.fill(x, d.y - 54, tw, 60, d.t.card);
    d.page.stroke(x, d.y - 54, tw, 60, d.t.border, 0.6);
    d.page.text(x + 10, d.y - 8, tile[0].toUpperCase(), 7, d.t.muted, { bold: true, maxWidth: tw - 20 });
    d.page.text(x + 10, d.y - 30, tile[1], 17, d.t.ink, { bold: true, maxWidth: tw - 20 });
    d.page.text(x + 10, d.y - 45, tile[2], 7.5, d.t.secondary, { maxWidth: tw - 20 });
    if (col === 2 || i === tiles.length - 1) d.y -= 72;
  });
  d.y -= 6;
  d.para(`Veteran revenue this month: ${usd(t.veteran.revenue)} (${n(t.veteran.won)} won x ${usd(input.ngt.value.veteran)}); ROAS on the Veteran share ${ratio(m.metrics.veteran.roas)}.`, 9, d.t.body);
  d.para(`How this is counted: every connected ad account's ad-level spend over the month's days (Meta's day, the account's timezone). Each ad's spend is split in the proportion of its GHL leads tagged veteran, army or neither; the Veteran figures are that split summed over every ad. Leads are contacts created in the month carrying the ad's AD ID; submissions and won are events in the month for such contacts. "Not NGT-earning" is everything that is not the Veteran share. Revenue is won x the amount VCN earns per Veteran enrollment, never the dollar value GHL carries on the opportunity. Read-only: nothing is written to Meta or GHL.`, 8, d.t.muted);
  return d.finish();
}
