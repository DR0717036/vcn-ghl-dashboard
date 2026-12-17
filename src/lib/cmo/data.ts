// The live numbers the CMO mode sees (owner request 2026-12-16;
// docs/DECISIONS.md #109): the same functions the Marketing page renders
// (split cards, active ads, enrollments by ad, NGT, the By ad table) plus
// the rep funnel (submissions → won → lost per rep), shaped for
// src/lib/cmo/context.ts. Reads the local cache only; never GHL or Meta.

import { fmtDateTime, fmtRangeShort, nyDayKey, type DateRange } from "@/lib/dates";
import { getDb, getState, lastSuccessfulSync } from "@/lib/db";
import { goalFor } from "@/lib/goals";
import { mappingConfig } from "@/lib/mapping-config";
import { businessConfig } from "@/lib/marketing/business";
import { byAdData } from "@/lib/marketing/byAd";
import { marketingConfig } from "@/lib/marketing/config";
import { activeAds, enrollmentsByAd, ngtData, splitCards, type AccountCard } from "@/lib/marketing/outcomes";
import { type SideFigures, type SideMetrics } from "@/lib/marketing/split";
import { wonEventsBetween } from "@/lib/commission";
import { activeReps, monthlyQuotaFor, repSettingsOn, type Rep } from "@/lib/reps";
import { submissionLedger } from "@/lib/submissions";
import { CORE_SYNC_KIND } from "@/lib/sync/core";
import type { CmoAdRow, CmoCard, CmoLiveInput, CmoRepRow, SideNums } from "./context";

const side = (f: SideFigures, m: SideMetrics): SideNums => ({ spend: f.spend, leads: f.leads, submissions: f.submissions, won: f.won, lost: f.lost, revenue: f.revenue, cpl: m.cpl, cps: m.cps, cpw: m.cpw, roas: m.roas });

function card(c: AccountCard): CmoCard {
  return {
    account: c.label,
    adsWithSpend: c.adsWithSpend,
    army: side(c.split.army, c.metrics.army),
    veteran: side(c.split.veteran, c.metrics.veteran),
    unattributed: side(c.split.unattributed, { cpl: null, cps: null, cpw: null, roas: null }),
    total: side(c.split.total, c.metrics.total),
    priorTotal: side(c.prev.total, c.prevMetrics.total),
  };
}

/** Won and lost per credited rep for contacts/opportunities in the range: won = first won event per opportunity (the Became Won rule), lost = leads created in the range whose live opportunity is lost, by that opportunity's owner. */
function repOutcomes(range: DateRange): { won: Map<string, number>; lost: Map<string, number> } {
  const won = new Map<string, number>();
  for (const w of wonEventsBetween(range.start, range.end)) won.set(w.userId ?? "", (won.get(w.userId ?? "") ?? 0) + 1);
  const army = mappingConfig.programs.army.pipelineId;
  const vet = mappingConfig.programs.veteran.pipelineId;
  const rows = getDb()
    .prepare(
      `SELECT o.contact_id, o.pipeline_id, o.status, COALESCE(o.assigned_to, '') AS assigned_to, COALESCE(o.updated_at, '') AS updated_at
         FROM opportunities o JOIN contacts c ON c.id = o.contact_id
        WHERE o.missing_since IS NULL AND c.date_added >= ? AND c.date_added < ?`,
    )
    .all(range.start.toISOString(), range.end.toISOString()) as unknown as { contact_id: string; pipeline_id: string; status: string; assigned_to: string; updated_at: string }[];
  const chosen = new Map<string, { program: boolean; updated: string; status: string; owner: string }>();
  for (const r of rows) {
    const program = r.pipeline_id === army || r.pipeline_id === vet;
    const cur = chosen.get(r.contact_id);
    if (!cur || (program && !cur.program) || (program === cur.program && r.updated_at > cur.updated)) chosen.set(r.contact_id, { program, updated: r.updated_at, status: r.status, owner: r.assigned_to });
  }
  const lost = new Map<string, number>();
  for (const c of chosen.values()) if (c.status === "lost") lost.set(c.owner, (lost.get(c.owner) ?? 0) + 1);
  return { won, lost };
}

/** Submissions → won → lost per rep on the roster for the range, with the rep's weekly goal and monthly quota. */
export function repFunnel(range: DateRange): CmoRepRow[] {
  const reps: Rep[] = activeReps(range);
  const subs = new Map<string, number>();
  for (const e of submissionLedger(range.start, range.end)) subs.set(e.userId ?? "", (subs.get(e.userId ?? "") ?? 0) + 1);
  const { won, lost } = repOutcomes(range);
  const goal = goalFor("programSubmissions", range);
  const day = nyDayKey(new Date(range.end.getTime() - 1));
  const rows: CmoRepRow[] = reps.map((r) => {
    const s = repSettingsOn(r, day);
    const manager = s.role === "manager";
    const q = monthlyQuotaFor(r, range.start, range.fullEnd);
    const g = goal?.perRep[r.userId];
    return {
      rep: r.name,
      role: manager ? "manager" : s.kpiMultiplier < 1 ? "part-time" : "full-time",
      submissions: subs.get(r.userId) ?? 0,
      won: won.get(r.userId) ?? 0,
      lost: lost.get(r.userId) ?? 0,
      weeklyGoal: manager || !g ? null : Math.round(g.rate * 100) / 100,
      monthlyQuota: manager ? null : q.full,
    };
  });
  const known = new Set(reps.map((r) => r.userId));
  const other = { submissions: 0, won: 0, lost: 0 };
  for (const [id, v] of subs) if (!known.has(id)) other.submissions += v;
  for (const [id, v] of won) if (!known.has(id)) other.won += v;
  for (const [id, v] of lost) if (!known.has(id)) other.lost += v;
  if (other.submissions || other.won || other.lost) rows.push({ rep: "Not a current rep (former reps, unassigned, admins)", role: "other", ...other, weeklyGoal: null, monthlyQuota: null });
  return rows.sort((a, b) => b.submissions - a.submissions || b.won - a.won || a.rep.localeCompare(b.rep));
}

const FUNNEL_DEFINITIONS: Record<string, string> = {
  leads: "Contacts created in the range (by contact id). A lead belongs to an ad when the contact carries that ad's AD ID (Adset ID, then Campaign ID, when the AD ID is missing); a contact with no Meta id is outside the ad tables and the account cards but inside the funnel totals.",
  leadType: "army = contact tagged 'army'; veteran = contact tagged 'veteran'; unknown = neither (a contact tagged both counts as unknown).",
  spendSplit: "Each ad's spend is divided in the proportion of its GHL leads by type; the unknown leads' share, and all of an ad's spend when it has no lead, is 'unattributed'. Ad sets, campaigns, accounts and All accounts are sums of their ads.",
  submissions: "The first entry per contact into CA 101 Submitted (Army CA) or an IAU App Submitted stage (Veteran G.I. Bill) inside the range, credited to the opportunity owner at the time.",
  won: "The first time an opportunity in a program pipeline reached status won inside the range (a count, by opportunity id).",
  lost: "A lead created in the range whose live opportunity (program pipelines first, latest updated) has status lost.",
  costPer: "cost per lead / submission / won = that side's spend divided by its count; null when the side has no spend or no count.",
  revenue: "won x the dollars VCN earns per won for the lead type (dollarsPerWon); unknown-type wons earn nothing here. ROAS = revenue / spend.",
  activeAds: "Only ads Meta reports with effective_status ACTIVE; best = the three cheapest submissions; flagged = spend above twice the account's average cost per submission with no submission.",
  priorPeriod: "The comparable previous period: the same elapsed portion of the period before (e.g. Dec 1-16 vs Nov 1-16).",
  ngt: "Spend funded = every connected ad account's ad-level spend since the funder's first day; the Veteran share is the Veteran part of the spend split; 'not NGT-earning' = Army + unattributed.",
};

/** Everything the CMO sees for a range. */
export function cmoLiveInput(range: DateRange, now: Date = new Date()): CmoLiveInput {
  const cfg = marketingConfig();
  const biz = businessConfig();
  const cards = splitCards(range, cfg, biz);
  const act = activeAds(range, now, cfg, biz);
  const enr = enrollmentsByAd(range, cfg, biz);
  const ngt = ngtData(now, cfg, biz);
  const byAd = byAdData(range, cfg);
  const metaAsOf = getState("meta:last_ok_at");
  const ghl = lastSuccessfulSync(CORE_SYNC_KIND);
  const budget = (r: { dailyBudget: number | null; lifetimeBudget: number | null; budgetFrom: "adset" | "campaign" | null }): string | null =>
    r.dailyBudget !== null ? `$${r.dailyBudget}/day${r.budgetFrom === "campaign" ? " (campaign budget)" : ""}` : r.lifetimeBudget !== null ? `$${r.lifetimeBudget} lifetime${r.budgetFrom === "campaign" ? " (campaign budget)" : ""}` : null;
  const activeRows: CmoAdRow[] = act.rows.map((r) => ({
    ad: r.name,
    adset: r.adsetName,
    campaign: r.campaignName,
    account: r.accountLabel,
    status: r.status,
    budget: budget(r),
    daysRunning: r.daysRunning,
    spend: r.spend,
    metaLeads: null,
    leads: r.leads,
    army: r.army,
    veteran: r.veteran,
    unknown: r.unknown,
    submissions: r.submissions,
    won: r.won,
    cps: r.cps,
    cpw: r.cpw,
    revenue: null,
    roas: null,
    best: r.best,
    flagged: r.flagged ? r.flagReason : null,
  }));
  const enrRows: CmoAdRow[] = enr.rows.map((r) => ({
    ad: r.name,
    adset: r.adsetName,
    campaign: r.campaignName,
    account: r.accountLabel,
    status: r.status,
    budget: null,
    daysRunning: null,
    spend: r.spend,
    metaLeads: null,
    leads: 0,
    army: r.wonArmy,
    veteran: r.wonVeteran,
    unknown: r.wonUnknown,
    submissions: 0,
    won: r.won,
    cps: null,
    cpw: r.cpw,
    revenue: r.revenue,
    roas: r.roas,
    best: null,
    flagged: null,
  }));
  const adRows: CmoAdRow[] = byAd.views.ad
    .filter((r) => r.level === "ad" || r.leads > 0 || (r.spend ?? 0) > 0)
    .map((r) => ({
      ad: r.level === "ad" ? r.name : `${r.name} (${r.level === "group" ? "no Meta id on the contact; tag/source only" : `known only to its ${r.level}`})`,
      adset: r.adsetName,
      campaign: r.campaignName ?? r.groupLabel,
      account: r.page ?? "—",
      status: null,
      budget: null,
      daysRunning: null,
      spend: r.spend ?? 0,
      metaLeads: r.metaLeads,
      leads: r.leads,
      army: 0,
      veteran: 0,
      unknown: 0,
      submissions: r.submissions,
      won: r.won,
      cps: r.cps,
      cpw: r.won > 0 && (r.spend ?? 0) > 0 ? (r.spend ?? 0) / r.won : null,
      revenue: null,
      roas: null,
      best: null,
      flagged: null,
    }));
  const all = cards.all;
  return {
    generatedAt: fmtDateTime(now),
    range: { key: range.key, label: range.label, text: fmtRangeShort(range.start, range.end, true), priorText: fmtRangeShort(range.prevStart, range.prevEnd, true) },
    metaAsOf: metaAsOf ? fmtDateTime(metaAsOf) : null,
    ghlAsOf: ghl?.finished_at ? fmtDateTime(ghl.finished_at) : null,
    value: { army: biz.enrollmentValue.army, veteran: biz.enrollmentValue.veteran },
    funder: { name: biz.funder.name, since: biz.funder.since, covers: biz.funder.covers, earnsFrom: biz.funder.earnsFrom },
    cards: [...cards.accounts.map(card), { ...card(all), account: "All accounts" }],
    outsideTheCards: { ...cards.outside, note: "Leads, submissions, won and lost in the range on contacts with no Meta ad id (tag or source only): in the funnel totals, outside the ad tables and the cards, no share of spend." },
    leadTypesInRange: { army: cards.coverage.army, veteran: cards.coverage.veteran, unknown: cards.coverage.unknown, taggedBoth: cards.coverage.taggedBoth },
    ads: adRows,
    activeAds: activeRows,
    accountAvgCps: act.accountAvgCps.map((a) => ({ account: a.label, avgCps: a.avgCps, spend: a.spend, submissions: a.submissions })),
    enrollmentsByAd: enrRows,
    ngt: {
      totalSpendFunded: ngt.total.total.spend,
      veteranShare: ngt.veteranShare,
      veteran: side(ngt.total.veteran, ngt.metrics.veteran),
      notEarningSpend: ngt.notEarningSpend,
      months: ngt.months.map((m) => ({ month: m.label, partial: m.partial, spend: m.split.total.spend, veteranSpend: m.split.veteran.spend, veteranLeads: m.split.veteran.leads, veteranSubmissions: m.split.veteran.submissions, veteranWon: m.split.veteran.won, costPerVeteranWon: m.metrics.veteran.cpw, notEarning: m.split.army.spend + m.split.unattributed.spend })),
    },
    reps: repFunnel(range),
    funnelDefinitions: FUNNEL_DEFINITIONS,
  };
}
