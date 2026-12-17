// The Marketing page's PDF exports (owner request 2026-12-16; docs/DECISIONS.md
// #108, #110), drawn with src/lib/pdf/doc.ts in the dashboard's dark theme or
// the white print theme (decision #109: theme = "dark" | "light").
//   renderMarketingPdf  — the account cards, the active ads, the enrollments by
//                         ad and the NGT section for one date range (landscape).
//   renderNgtMonthPdf   — the NGT section for one month only; no Army detail
//                         beyond the split total (portrait).
// The ad tables are the same unified rows the page renders (AdTableRow), so
// the PDF and the page agree. Won is a count and revenue = won x the
// enrollment value in config/marketing-business.json; the value GHL carries
// on the opportunity appears nowhere here.

import { LETTER_LANDSCAPE, LETTER_PORTRAIT } from "@/lib/pdf/core";
import { Doc, table, type Col, type PdfTheme } from "@/lib/pdf/doc";
import type { AccountCard, NgtData, NgtMonth, SplitCards } from "@/lib/marketing/outcomes";
import type { SideFigures, SideMetrics } from "@/lib/marketing/split";
import type { AdTableRow } from "@/lib/marketing/tableRows";

const usd = (v: number | null | undefined, digits = 0) => (v === null || v === undefined ? "—" : v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits }));
const n = (v: number) => v.toLocaleString("en-US");
const ratio = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v.toFixed(2)}×`);
const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`);
const shortId = (id: string | null) => (id ? `…${id.slice(-6)}` : "—");

// ---- the account cards ------------------------------------------------------------------------------

function sideRows(card: AccountCard, value: Record<"army" | "veteran", number>): { cells: string[]; bold?: boolean }[] {
  const s = card.split;
  const p = card.prev;
  const m = card.metrics;
  const pm = card.prevMetrics;
  const row = (label: string, f: (x: SideFigures) => string) => ({ cells: [label, f(s.army), f(s.veteran), f(s.unattributed), f(s.total), f(p.total)] });
  const met = (k: keyof SideMetrics, fmt: (v: number | null) => string) => ({ cells: [k === "cpl" ? "Cost / lead" : k === "cps" ? "Cost / submission" : k === "cpw" ? "Cost / won (range)" : "ROAS", fmt(m.army[k]), fmt(m.veteran[k]), "—", fmt(m.total[k]), fmt(pm.total[k])] });
  const tr = card.trailing.metrics;
  const ngt: { cells: string[]; bold?: boolean }[] = card.ngt.earnings === null ? [] : [{ cells: ["NGT earned", "—", usd(card.ngt.earnings), "—", usd(card.ngt.earnings), ""] }, { cells: ["NGT ROAS", "—", "—", "—", ratio(card.ngt.roas), ""] }];
  return [
    { cells: ["Spend", usd(s.army.spend), usd(s.veteran.spend), usd(s.unattributed.spend), usd(s.total.spend), usd(p.total.spend)], bold: true },
    row("Leads", (x) => n(x.leads)),
    row("Submissions", (x) => n(x.submissions)),
    row("Won", (x) => n(x.won)),
    row("Lost", (x) => n(x.lost)),
    met("cps", (v) => usd(v)),
    { cells: ["Cost / won (trailing 90d)", usd(tr.army.cpw), usd(tr.veteran.cpw), "—", usd(tr.total.cpw), ""], bold: true },
    met("cpw", (v) => usd(v)),
    { cells: ["Revenue", usd(s.army.revenue), usd(s.veteran.revenue), "—", usd(s.total.revenue), usd(p.total.revenue)] },
    met("roas", ratio),
    ...ngt,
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
  /** Ads Meta reports ACTIVE, cheapest submission first (the page's Active ads rows). */
  active: AdTableRow[];
  /** Ads with a won in the range (the page's Enrollments by ad rows). */
  enrollments: AdTableRow[];
  wonElsewhere: { coarse: number; placed: number; unplaced: number; total: number };
  /** The thresholds in force (decision #116: one set for every account), in words. */
  thresholds: { account: string; cps: string; cpwVeteran?: string; cpwArmy?: string }[];
  attributionNote: string;
  typeRule: string;
  ngt: NgtData;
  theme?: PdfTheme;
}

const conf = (r: AdTableRow) => (r.confidence === "low" ? "low" : "ok");

function ngtMonthRows(months: NgtMonth[]): { cells: string[] }[] {
  return months.map((m) => {
    const t = m.split;
    return { cells: [`${m.label}${m.partial ? " (partial)" : ""}`, usd(t.total.spend), pct(t.total.spend > 0 ? t.veteran.spend / t.total.spend : null), usd(t.veteran.spend), n(t.veteran.leads), n(t.veteran.submissions), n(t.veteran.won), usd(m.metrics.veteran.cpw), usd(m.earnings), ratio(m.earningsRoas), usd(t.veteran.revenue), usd(t.army.spend + t.unattributed.spend)] };
  });
}

const NGT_COLS: Col[] = [
  { label: "Month", w: 72 },
  { label: "Spend funded", w: 62, align: "right" },
  { label: "Vet share", w: 48, align: "right" },
  { label: "Vet spend", w: 60, align: "right" },
  { label: "Vet leads", w: 48, align: "right" },
  { label: "Vet subs", w: 44, align: "right" },
  { label: "Vet won", w: 42, align: "right" },
  { label: "Cost / vet won", w: 66, align: "right" },
  { label: "NGT earned", w: 64, align: "right" },
  { label: "NGT ROAS", w: 48, align: "right" },
  { label: "VCN revenue", w: 62, align: "right" },
  { label: "Not earning", w: 66, align: "right" },
];

function ngtSection(d: Doc, ngt: NgtData, withMonths: boolean, typeRule: string): void {
  d.kicker(`${ngt.name} · funder since ${ngt.sinceLabel}`);
  d.title(`${ngt.name}: spend funded, what the Veteran side produced, and ${ngt.name}'s return`, 13);
  const t = ngt.total;
  const tiles: [string, string, string][] = [
    ["Total spend funded", usd(t.total.spend), `${ngt.sinceLabel} to today · ${ngt.covers}`],
    [`${ngt.name} earned`, usd(ngt.earnings), `${n(t.veteran.won)} Veteran won × ${usd(ngt.earnsPerWon)}`],
    [`${ngt.name} ROAS`, ratio(ngt.earningsRoas), "earned ÷ all spend funded"],
    ["Veteran share of spend", `${pct(ngt.veteranShare)} · ${usd(t.veteran.spend)}`, "by lead outcome share"],
    ["Veteran leads · subs · won", `${n(t.veteran.leads)} · ${n(t.veteran.submissions)} · ${n(t.veteran.won)}`, `cost per Veteran won ${usd(ngt.metrics.veteran.cpw)}`],
    ["VCN Veteran revenue", usd(t.veteran.revenue), `at ${usd(ngt.value.veteran)} per won`],
    ["Not NGT-earning", usd(ngt.notEarningSpend), `Army ${usd(t.army.spend)} + unattributed ${usd(t.unattributed.spend)}`],
  ];
  const tw = (d.width - 6 * 6) / 7;
  d.ensure(60);
  tiles.forEach((tile, i) => {
    const x = d.left + i * (tw + 6);
    d.page.fill(x, d.y - 46, tw, 52, d.t.card);
    d.page.stroke(x, d.y - 46, tw, 52, d.t.border, 0.6);
    d.page.text(x + 6, d.y - 6, tile[0].toUpperCase(), 6, d.t.muted, { bold: true, maxWidth: tw - 12 });
    d.page.text(x + 6, d.y - 24, tile[1], 11.5, d.t.ink, { bold: true, maxWidth: tw - 12 });
    d.page.text(x + 6, d.y - 38, tile[2], 6.4, d.t.secondary, { maxWidth: tw - 12 });
  });
  d.y -= 62;
  if (withMonths) {
    table(d, d.left, NGT_COLS, ngtMonthRows(ngt.months), { fontSize: 7.5, rowH: 12.5, totalRow: ["Total", usd(t.total.spend), pct(ngt.veteranShare), usd(t.veteran.spend), n(t.veteran.leads), n(t.veteran.submissions), n(t.veteran.won), usd(ngt.metrics.veteran.cpw), usd(ngt.earnings), ratio(ngt.earningsRoas), usd(t.veteran.revenue), usd(ngt.notEarningSpend)] });
  }
  d.para(`Spend funded = every connected ad account's ad-level spend from ${ngt.sinceLabel} (Meta's day, the account's timezone). Per account, the spend of ads with no GHL lead is unattributed and the rest is divided by the type shares of every lead on the account, those carrying its ad ids and those placed on it by source, form name or tag; the Veteran share is that split summed. ${typeRule} Veteran leads, submissions and won are GHL's own counts for Veteran-type contacts that came from a Meta ad (AD ID on the contact). ${ngt.name} earned = Veteran won × ${usd(ngt.earnsPerWon)}, the funder's average earnings per Veteran won; ${ngt.name} ROAS = that ÷ all the spend it funded, Army and unattributed included. VCN revenue is won × ${usd(ngt.value.veteran)}. Not NGT-earning = the Army share plus the unattributed share. Nothing here is the dollar value GHL carries on the opportunity.`, 7.5, d.t.muted);
}

/** The full Marketing report for a range (landscape Letter). */
export function renderMarketingPdf(input: MarketingPdfInput): Buffer {
  const d = new Doc(LETTER_LANDSCAPE, { title: `VCN · Marketing (Meta ads) · ${input.rangeLabel}`, right: `Generated ${input.generatedAt} · Meta data as of ${input.metaAsOf ?? "no sync yet"}` }, input.theme ?? "dark");
  d.kicker("Marketing · Meta ads · read-only");
  d.title(`Army vs Veteran by lead outcome share · ${input.rangeText}`, 16);
  d.para(`Compared with ${input.prevText} (the "Prior total" column). Per account, the spend of ads with no GHL lead is "unattributed" and the rest is divided by the type shares of every lead on the card: leads carrying the account's ad ids plus leads with no usable Meta id placed on the account by the Facebook page in their source, their Zapier source / form name or their tag (config/marketing.json); All accounts is the sum of the accounts. ${input.typeRule} Leads = contacts created in the range carrying the ad's AD ID; submissions and won = events in the range for such contacts; lost = those leads whose live opportunity is lost. Revenue = won x the enrollment value (Army ${usd(input.cards.value.army)}, Veteran ${usd(input.cards.value.veteran)}); ROAS = revenue / spend. Won is a count; the dollar value GHL carries on the opportunity appears nowhere in this report.${input.cards.partial ? " The range is still in progress: changes in won, revenue and ROAS against the prior period are early." : ""}`, 8, d.t.secondary);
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
  const all = input.cards.all.split;
  const pc = input.cards.placement;
  const at = input.cards.all.attributed;
  d.para(`Leads on the cards: ${n(at.adLevel)} by AD ID, ${n(at.coarse)} by Adset / Campaign ID only, ${n(at.placed)} placed on an account by source, form name or tag (leads without a usable Meta id in the range: page name ${n(pc.page)}, source / form ${n(pc.source)}, tag ${n(pc.tag)}, unplaced ${n(pc.none)}). Unattributed spend on the All accounts card: ${usd(all.noLeadSpend)} on ${n(all.zeroLeadAds)} ad${all.zeroLeadAds === 1 ? "" : "s"} with no GHL leads and ${usd(all.unattributed.spend - all.noLeadSpend)} on leads of unknown type. Unplaced (not on any card): ${n(o.leads)} leads, ${n(o.submissions)} submissions and ${n(o.won)} won in the range have no usable Meta id and matched no placement rule${o.unknownIds ? ` (${n(o.unknownIds)} carry ids Meta never sent)` : ""}; they are in the funnel on the Marketing page but take no share of spend. Lead types in the range: ${n(input.cards.coverage.army)} Army, ${n(input.cards.coverage.veteran)} Veteran, ${n(input.cards.coverage.unknown)} unknown (${n(input.cards.coverage.byPipeline)} by pipeline, ${n(input.cards.coverage.byTags)} by tags). ${input.attributionNote}`, 7.5, d.t.muted);

  // Active ads
  d.newPage();
  d.kicker("Active ads");
  d.title(`Ads Meta reports as ACTIVE · ${input.rangeText} · cheapest submission first · ad-id attributed leads only`, 13);
  const cols: Col[] = [
    { label: "Ad", w: 118 },
    { label: "Ad ID", w: 44 },
    { label: "Start", w: 46 },
    { label: "Ad set", w: 76 },
    { label: "Account", w: 62 },
    { label: "Spend", w: 42, align: "right" },
    { label: "Meta / GHL", w: 48, align: "right" },
    { label: "Match", w: 34, align: "right" },
    { label: "A / V / ?", w: 44, align: "right" },
    { label: "Subs", w: 28, align: "right" },
    { label: "Won", w: 28, align: "right" },
    { label: "Cost/sub", w: 42, align: "right" },
    { label: "Cost/won", w: 42, align: "right" },
    { label: "Conf.", w: 30, align: "right" },
  ];
  const rows = input.active.map((r) => ({
    cells: [`${r.best ? `#${r.best} ` : ""}${r.flagged ? "! " : ""}${r.trackingGap ? "~ " : ""}${r.name}`, shortId(r.id), r.startDay ?? "—", r.adsetName ?? "—", r.accountLabel ?? "—", usd(r.spend), `${r.metaLeads === null ? "—" : n(r.metaLeads)} / ${n(r.leads)}`, pct(r.matchRate), `${n(r.army)}/${n(r.veteran)}/${n(r.unknown)}`, n(r.submissions), n(r.won), usd(r.cps), usd(r.cpw), conf(r)],
    color: r.flagged ? d.t.warn : d.t.body,
    bold: Boolean(r.best),
    marker: r.best ? d.t.good : r.flagged ? d.t.warn : undefined,
  }));
  table(d, d.left, cols, rows, { fontSize: 7.2, rowH: 12.5 });
  const flagged = input.active.filter((r) => r.flagged);
  const gaps = input.active.filter((r) => r.trackingGap);
  d.para(`#1–#3 = the three cheapest trailing 90-day costs per won among active ads, at or under the cost-per-won threshold for the ad's majority lead type. "!" = spend above the flag multiple of that threshold with no submission: ${flagged.length ? flagged.map((r) => `${r.name} (${usd(r.spend)}, ${r.accountLabel})`).join("; ") : "none"}. "~" = tracking gap (GHL leads under the cutoff share of Meta's leads; no verdict on those rows): ${gaps.length ? gaps.map((r) => `${r.name} ${pct(r.matchRate)}`).join("; ") : "none"}. Thresholds in force: ${input.thresholds.map((t) => `${t.account} ${t.cps}`).join(" · ")}. Conf. = low under the confidence rule (few submissions or wons). Meta / GHL = Meta's lead count / GHL contacts carrying the AD ID; Match = GHL ÷ Meta. ${input.attributionNote}`, 7.5, d.t.muted);

  // Enrollments by ad
  d.kicker("Enrollments by ad");
  d.title(`Every ad that produced a won in the range · ${input.rangeText}`, 13);
  const ecols: Col[] = [
    { label: "Ad", w: 150 },
    { label: "Ad ID", w: 48 },
    { label: "Start", w: 48 },
    { label: "Ad set", w: 90 },
    { label: "Account", w: 80 },
    { label: "Spend", w: 50, align: "right" },
    { label: "Won A/V/?", w: 64, align: "right" },
    { label: "Cost/won", w: 50, align: "right" },
    { label: "Revenue", w: 56, align: "right" },
    { label: "ROAS", w: 36, align: "right" },
    { label: "Conf.", w: 30, align: "right" },
  ];
  const erows = input.enrollments.map((r) => ({ cells: [r.name, shortId(r.id), r.startDay ?? "—", r.adsetName ?? "—", r.accountLabel ?? "—", usd(r.spend), `${n(r.won)} (${n(r.wonArmy)}/${n(r.wonVeteran)}/${n(r.wonUnknown)})`, usd(r.cpw), usd(r.revenue), ratio(r.roas), conf(r)] }));
  const et = input.enrollments.reduce((s, r) => ({ spend: s.spend + (r.spend ?? 0), won: s.won + r.won, revenue: s.revenue + (r.revenue ?? 0) }), { spend: 0, won: 0, revenue: 0 });
  table(d, d.left, ecols, erows, { fontSize: 7.5, rowH: 12.5, totalRow: ["All ads with a won", "", "", "", "", usd(et.spend), n(et.won), usd(et.won > 0 && et.spend > 0 ? et.spend / et.won : null), usd(et.revenue), ratio(et.spend > 0 ? et.revenue / et.spend : null), ""] });
  d.para(`${n(input.wonElsewhere.total)} won in the range in all: ${n(et.won)} from these ads, ${n(input.wonElsewhere.coarse)} from contacts known only to an ad set or campaign, ${n(input.wonElsewhere.placed)} on leads placed on an account by source, form or tag (on the cards, not in this table), ${n(input.wonElsewhere.unplaced)} unplaced. This table and the active ads table count ad-id attributed leads only. Won A/V/? = Army / Veteran / unknown type; an unknown-type won earns no revenue here. ${input.attributionNote}`, 7.5, d.t.muted);

  // NGT
  d.newPage();
  ngtSection(d, input.ngt, true, input.typeRule);
  return d.finish();
}

/** The NGT section for one month (portrait Letter): Veteran figures, the funder's return and the not-earning total, no Army detail. */
export function renderNgtMonthPdf(input: { month: NgtMonth; ngt: Pick<NgtData, "name" | "sinceLabel" | "covers" | "value" | "earnsPerWon">; generatedAt: string; metaAsOf: string | null; typeRule: string; theme?: PdfTheme }): Buffer {
  const m = input.month;
  const t = m.split;
  const d = new Doc(LETTER_PORTRAIT, { title: `VCN · ${input.ngt.name} monthly · ${m.label}`, right: `Generated ${input.generatedAt} · Meta data as of ${input.metaAsOf ?? "no sync yet"}` }, input.theme ?? "light");
  d.kicker(`${input.ngt.name} · funder since ${input.ngt.sinceLabel} · ${input.ngt.covers}`);
  d.title(`${m.label}${m.partial ? ` (${m.since} to ${m.until})` : ""}`, 18);
  const tiles: [string, string, string][] = [
    ["Spend funded", usd(t.total.spend), `${m.since} to ${m.until}, every connected ad account`],
    [`${input.ngt.name} earned`, usd(m.earnings), `${n(t.veteran.won)} Veteran won × ${usd(input.ngt.earnsPerWon)}`],
    [`${input.ngt.name} ROAS`, ratio(m.earningsRoas), "earned ÷ the month's spend funded"],
    ["Veteran share of spend", `${pct(t.total.spend > 0 ? t.veteran.spend / t.total.spend : null)}`, `${usd(t.veteran.spend)} by lead outcome share`],
    ["Veteran leads", n(t.veteran.leads), "Veteran-type contacts from a Meta ad"],
    ["Veteran submissions", n(t.veteran.submissions), `cost per submission ${usd(m.metrics.veteran.cps)}`],
    ["Veteran won", n(t.veteran.won), `cost per Veteran won ${usd(m.metrics.veteran.cpw)}`],
    ["Not NGT-earning", usd(t.army.spend + t.unattributed.spend), "the rest of the spend (split total)"],
    ["VCN Veteran revenue", usd(t.veteran.revenue), `at ${usd(input.ngt.value.veteran)} per won`],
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
  d.para(`${input.ngt.name} earned ${usd(m.earnings)} this month from ${n(t.veteran.won)} Veteran won at ${usd(input.ngt.earnsPerWon)} each, against ${usd(t.total.spend)} of spend funded: a return of ${ratio(m.earningsRoas)}. VCN's Veteran revenue was ${usd(t.veteran.revenue)} (${n(t.veteran.won)} won × ${usd(input.ngt.value.veteran)}); ROAS on the Veteran share ${ratio(m.metrics.veteran.roas)}.`, 9, d.t.body);
  d.para(`How this is counted: every connected ad account's ad-level spend over the month's days (Meta's day, the account's timezone). Per account, the spend of ads with no GHL lead is unattributed and the rest is divided by the type shares of every lead on the account (those carrying its ad ids and those placed on it by source, form name or tag); the Veteran figures are that split summed over the accounts. ${input.typeRule} Leads are contacts created in the month carrying the ad's AD ID; submissions and won are events in the month for such contacts. "Not NGT-earning" is everything that is not the Veteran share. ${input.ngt.name} ROAS counts all the spend funded because the funder pays for all of it. Nothing here is the dollar value GHL carries on the opportunity. Read-only: nothing is written to Meta or GHL.`, 8, d.t.muted);
  return d.finish();
}
