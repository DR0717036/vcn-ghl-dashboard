// The Marketing page (Meta ads) data (owner request 2026-12-14; docs/DECISIONS.md
// #104). Reads the local cache only: the Meta tables filled by src/lib/meta/sync.ts
// and the same GHL tables every other page uses. Nothing here calls Meta or GHL.
//
// Attribution (config/marketing.json): each marketing campaign ("group") owns
// the GHL contacts that carry one of its tags or sources, and the Meta
// campaigns that map to it: by the ad account's default campaign first
// (every campaign in a connected account belongs to that account's campaign,
// whatever its name or ad text says), then, for accounts without a default,
// by campaign name pattern, then by ad text. Ad accounts (Facebook pages) are a breakdown of the Meta side only:
// GHL records the campaign tag, not the page, so GHL outcomes are not split
// by page. Every GHL figure is period-based like the
// rest of the dashboard — leads created, appointments booked, submissions
// (the submission ledger) and enrollments (first won transition) inside the
// selected range — and is a filter of the list the dashboard already counts,
// so the groups plus "No campaign" add up to the page totals exactly:
//   leads        = contacts created in the range (New Leads card)
//   appointments = appointments booked in the range (Appointments Booked card)
//   submissions  = submissionLedger(range) (Program Submissions)
//   enrollments  = wonEventsBetween(range) (Enrolled / Won, Became Won During Period)
// Spend, impressions, clicks and Meta leads come from the daily campaign-level
// insights (Meta's day is the ad account's timezone). Commission is each rep's
// estimate for the range, shared across groups by the rep's events in each.

import { getDb, getState } from "@/lib/db";
import { addDays, fmtRangeShort, nyDayKey, startOfWeek, type DateRange } from "@/lib/dates";
import { commissionBetween, isWonBased, planFor, wonEventsBetween } from "@/lib/commission";
import { buildLeads, leadsConfig, type Lead } from "@/lib/leads";
import { accountLabel, maskAccountId, metaConfigured } from "@/lib/meta/env";
import { metaAccountsList, metaCounts } from "@/lib/meta/store";
import { salesReps } from "@/lib/reps";
import { submissionLedger } from "@/lib/submissions";
import { accountConfig, groupForAccount, groupForCampaignName, groupForContact, isOnMeta, marketingConfig, type CampaignGroup, type MarketingConfig } from "@/lib/marketing/config";

export const NO_GROUP = "none";
export const NO_GROUP_LABEL = "No campaign (unattributed)";
export const UNMAPPED = "unmapped";

/** The display name of an ad account: the page label from config/marketing.json (matched by id suffix), else Meta's own name, else the masked id. Full ids are never shown. */
export function accountDisplay(id: string, metaName: string | null | undefined, cfg: MarketingConfig = marketingConfig()): string {
  return accountConfig(id, cfg)?.label ?? accountLabel(metaName, id);
}

export { n, usd } from "@/lib/marketing/format";
import { n, usd } from "@/lib/marketing/format";
const norm = (s: string) => s.trim().toLowerCase();
const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);

/** Meta's day keys covering a range (New York instants → YYYY-MM-DD; Meta reports in the account's own timezone, a few hours behind). */
export function dayKeysOf(range: { start: Date; end: Date }): { since: string; until: string } {
  return { since: nyDayKey(range.start), until: nyDayKey(new Date(range.end.getTime() - 1)) };
}

// ---- Meta side ------------------------------------------------------------------------------------

export interface MetaTotals {
  spend: number;
  impressions: number;
  clicks: number;
  linkClicks: number;
  reachDays: number;
  /** Σ frequency × impressions, for an impressions-weighted average daily frequency. */
  freqWeight: number;
  leads: number;
  leadsOnsite: number;
  leadsOffsite: number;
  days: number;
}
export const emptyMeta = (): MetaTotals => ({ spend: 0, impressions: 0, clicks: 0, linkClicks: 0, reachDays: 0, freqWeight: 0, leads: 0, leadsOnsite: 0, leadsOffsite: 0, days: 0 });
function addMeta(t: MetaTotals, r: MetaTotals): MetaTotals {
  t.spend += r.spend;
  t.impressions += r.impressions;
  t.clicks += r.clicks;
  t.linkClicks += r.linkClicks;
  t.reachDays += r.reachDays;
  t.freqWeight += r.freqWeight;
  t.leads += r.leads;
  t.leadsOnsite += r.leadsOnsite;
  t.leadsOffsite += r.leadsOffsite;
  t.days += r.days;
  return t;
}
export const ctrOf = (t: MetaTotals) => div(t.clicks * 100, t.impressions);
export const cpmOf = (t: MetaTotals) => div(t.spend * 1000, t.impressions);
export const cpcOf = (t: MetaTotals) => div(t.spend, t.clicks);
export const cplOf = (t: MetaTotals) => div(t.spend, t.leads);
export const freqOf = (t: MetaTotals) => div(t.freqWeight, t.impressions);

type ObjRow = { object_id: string; account_id: string; campaign_id: string | null; adset_id: string | null; spend: number; impressions: number; clicks: number; link_clicks: number; reach_days: number; freq_weight: number; leads: number; leads_onsite: number; leads_offsite: number; days: number };
export type ObjTotals = MetaTotals & { accountId: string; campaignId: string | null; adsetId: string | null };

export function metaByObject(level: "account" | "campaign" | "adset" | "ad", since: string, until: string): Map<string, ObjTotals> {
  const rows = getDb()
    .prepare(
      `SELECT object_id, account_id, MIN(campaign_id) AS campaign_id, MIN(adset_id) AS adset_id, SUM(spend) AS spend, SUM(impressions) AS impressions, SUM(clicks) AS clicks, SUM(link_clicks) AS link_clicks,
              SUM(reach) AS reach_days, SUM(COALESCE(frequency, 0) * impressions) AS freq_weight, SUM(leads) AS leads, SUM(leads_onsite) AS leads_onsite, SUM(leads_offsite) AS leads_offsite, COUNT(*) AS days
         FROM meta_insights WHERE level = ? AND day >= ? AND day <= ? GROUP BY object_id, account_id`,
    )
    .all(level, since, until) as unknown as ObjRow[];
  const out = new Map<string, ObjTotals>();
  for (const r of rows) out.set(r.object_id, { accountId: r.account_id, campaignId: r.campaign_id, adsetId: r.adset_id, spend: r.spend, impressions: r.impressions, clicks: r.clicks, linkClicks: r.link_clicks, reachDays: r.reach_days, freqWeight: r.freq_weight, leads: r.leads, leadsOnsite: r.leads_onsite, leadsOffsite: r.leads_offsite, days: r.days });
  return out;
}

export interface CampaignInfo {
  id: string;
  accountId: string;
  name: string | null;
  status: string | null;
  effectiveStatus: string | null;
  objective: string | null;
  group: CampaignGroup | null;
  /** How the group was found: the campaign's own name, its ad account's default campaign, or (failing both) the names and text of its ad sets and ads. */
  matchedBy: "account" | "name" | "ads" | null;
}
/** Every Meta campaign with its marketing group: the first config entry whose pattern matches the campaign name; failing that, its ad account's default campaign; failing that, the first entry whose pattern matches the campaign's ad set names, ad names, titles or bodies. */
export function campaignIndex(cfg: MarketingConfig): Map<string, CampaignInfo> {
  const db = getDb();
  const rows = db.prepare(`SELECT id, account_id, name, status, effective_status, objective FROM meta_campaigns`).all() as unknown as { id: string; account_id: string; name: string | null; status: string | null; effective_status: string | null; objective: string | null }[];
  const adText = new Map<string, string[]>();
  const push = (campaignId: string | null, ...parts: (string | null)[]) => {
    if (!campaignId) return;
    const list = adText.get(campaignId) ?? [];
    for (const p of parts) if (p) list.push(p);
    adText.set(campaignId, list);
  };
  for (const r of db.prepare(`SELECT campaign_id, name FROM meta_adsets`).all() as unknown as { campaign_id: string | null; name: string | null }[]) push(r.campaign_id, r.name);
  for (const r of db.prepare(`SELECT campaign_id, name, title, body FROM meta_ads`).all() as unknown as { campaign_id: string | null; name: string | null; title: string | null; body: string | null }[]) push(r.campaign_id, r.name, r.title, r.body);
  return new Map(
    rows.map((r) => {
      const byAccount = groupForAccount(r.account_id, cfg);
      const byName = byAccount ? null : groupForCampaignName(r.name, cfg);
      const byAds = byAccount || byName ? null : groupForCampaignName((adText.get(r.id) ?? []).join(" \n "), cfg);
      return [r.id, { id: r.id, accountId: r.account_id, name: r.name, status: r.status, effectiveStatus: r.effective_status, objective: r.objective, group: byAccount ?? byName ?? byAds, matchedBy: byAccount ? "account" : byName ? "name" : byAds ? "ads" : null }];
    }),
  );
}

// ---- GHL side -------------------------------------------------------------------------------------

export interface GhlTotals {
  leads: number;
  appointments: number;
  submissions: number;
  enrollments: number;
  oppValue: number;
  commission: number;
}
const emptyGhl = (): GhlTotals => ({ leads: 0, appointments: 0, submissions: 0, enrollments: 0, oppValue: 0, commission: 0 });

type ContactLite = { id: string; tags: string | null; source: string | null };
function groupOfContact(c: ContactLite | undefined, cfg: MarketingConfig): string {
  if (!c) return NO_GROUP;
  let tags: string[] = [];
  try {
    tags = c.tags ? (JSON.parse(c.tags) as string[]) : [];
  } catch {
    tags = [];
  }
  return groupForContact(tags, c.source, cfg)?.key ?? NO_GROUP;
}
function contactsById(ids: string[]): Map<string, ContactLite> {
  const out = new Map<string, ContactLite>();
  const db = getDb();
  const uniq = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < uniq.length; i += 500) {
    const chunk = uniq.slice(i, i + 500);
    for (const r of db.prepare(`SELECT id, tags, source FROM contacts WHERE id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as unknown as ContactLite[]) out.set(r.id, r);
  }
  return out;
}

export interface GhlByGroup {
  groups: Map<string, GhlTotals>;
  /** Per group, the ids behind each step (for the drilldowns and the reconcile check). */
  leadIds: Map<string, string[]>;
  apptIds: Map<string, string[]>;
  /** Commission note: how the reps' estimates were shared out. */
  commissionNote: string;
}

/** Every GHL figure by group for [start, end): leads created, appointments booked, submissions, enrollments and Opportunity Value, plus the reps' commission shared by their events. */
export function ghlByGroup(start: Date, end: Date, cfg: MarketingConfig = marketingConfig()): GhlByGroup {
  const db = getDb();
  const s = start.toISOString();
  const e = end.toISOString();
  const groups = new Map<string, GhlTotals>();
  const leadIds = new Map<string, string[]>();
  const apptIds = new Map<string, string[]>();
  const get = (k: string) => {
    let t = groups.get(k);
    if (!t) {
      t = emptyGhl();
      groups.set(k, t);
    }
    return t;
  };
  for (const g of cfg.campaigns) get(g.key);
  get(NO_GROUP);

  // leads created
  for (const c of db.prepare(`SELECT id, tags, source FROM contacts WHERE date_added >= ? AND date_added < ?`).all(s, e) as unknown as ContactLite[]) {
    const k = groupOfContact(c, cfg);
    get(k).leads += 1;
    leadIds.set(k, [...(leadIds.get(k) ?? []), c.id]);
  }
  // appointments booked (by appointment id, like the Appointments Booked card), attributed by the contact
  const appts = db.prepare(`SELECT id, contact_id FROM appointments WHERE deleted = 0 AND date_added >= ? AND date_added < ?`).all(s, e) as unknown as { id: string; contact_id: string | null }[];
  const ledger = submissionLedger(start, end);
  const wons = wonEventsBetween(start, end);
  const contacts = contactsById([...appts.map((a) => a.contact_id ?? ""), ...ledger.map((l) => l.contactId ?? ""), ...wons.map((w) => w.contactId ?? "")]);
  const groupOf = (contactId: string | null) => (contactId ? groupOfContact(contacts.get(contactId), cfg) : NO_GROUP);
  for (const a of appts) {
    const k = groupOf(a.contact_id);
    get(k).appointments += 1;
    apptIds.set(k, [...(apptIds.get(k) ?? []), a.id]);
  }
  // submissions and enrollments, with the per-rep event counts the commission share needs
  const subsByRep = new Map<string, Map<string, number>>(); // rep → group → count
  const wonsByRep = new Map<string, Map<string, number>>();
  const bump = (m: Map<string, Map<string, number>>, rep: string | null, k: string) => {
    if (!rep) return;
    const inner = m.get(rep) ?? new Map<string, number>();
    inner.set(k, (inner.get(k) ?? 0) + 1);
    m.set(rep, inner);
  };
  for (const l of ledger) {
    const k = groupOf(l.contactId);
    get(k).submissions += 1;
    bump(subsByRep, l.userId, k);
  }
  for (const w of wons) {
    const k = groupOf(w.contactId);
    const t = get(k);
    t.enrollments += 1;
    t.oppValue += w.value ?? 0;
    bump(wonsByRep, w.userId, k);
  }
  // commission: each rep's estimate for the range, shared across groups in proportion to the rep's paying events in each
  const comm = commissionBetween(start, end);
  let shared = 0;
  for (const rep of salesReps) {
    const amount = comm.get(rep.userId)?.amount ?? 0;
    if (amount <= 0) continue;
    const events = (isWonBased(planFor(rep)) ? wonsByRep : subsByRep).get(rep.userId);
    const total = events ? [...events.values()].reduce((a, b) => a + b, 0) : 0;
    if (!events || total === 0) {
      get(NO_GROUP).commission += amount;
      continue;
    }
    for (const [k, c] of events) get(k).commission += (amount * c) / total;
    shared += amount;
  }
  return { groups, leadIds, apptIds, commissionNote: `Commission — each rep's estimate for the range (the plan in config/commission.json, priced month by month) shared across campaigns in proportion to the rep's paying events in each: submissions for per-submission plans, wons for per-won plans (${usd(shared)} shared).` };
}

// ---- the page ------------------------------------------------------------------------------------

export type TileFormat = "usd" | "count" | "ratio" | "pct";

export interface Tile {
  key: string;
  title: string;
  subtitle: string;
  format: TileFormat;
  value: number | null;
  unavailableReason?: string;
  prev: number | null;
  /** Lower is better (costs): the change color flips. */
  lowerIsBetter?: boolean;
  /** Second figure shown beside the value ("leads in GHL"). */
  second?: { label: string; value: number | null; prev: number | null };
  breakdown: { label: string; value: string }[];
  notes: string[];
  drill?: { which: string; group: string } | null;
}

export interface GroupRow {
  key: string;
  label: string;
  /** True when Meta campaigns map to this group (an account default or a name pattern): its spend and costs are real. False for a campaign with no connected ad account and for No campaign: GHL outcomes only. */
  mapped: boolean;
  campaigns: number;
  meta: MetaTotals;
  ghl: GhlTotals;
  trueCost: number;
  cpl: number | null;
  cplGhl: number | null;
  cpa: number | null;
  cps: number | null;
  cpe: number | null;
  cpeTrue: number | null;
  roas: number | null;
  subsPer1k: number | null;
}

export interface TableRow {
  id: string;
  name: string;
  /** Campaign rows: the account; ad set rows: the campaign; ad rows: the ad set. */
  parent: string;
  campaignName: string;
  accountName: string;
  status: string;
  objective?: string;
  groupKey: string;
  groupLabel: string;
  /** How the campaign was mapped: its own name, its ad account's default, or its ad set / ad text. */
  groupBy: "account" | "name" | "ads" | null;
  meta: MetaTotals;
  ctr: number | null;
  cpm: number | null;
  cpc: number | null;
  cpl: number | null;
  freq: number | null;
  /** Submissions per $1,000 of spend for the row's group (GHL knows the campaign group, never the ad); null when unmapped or no spend. */
  subsPer1k: number | null;
  /** True when the subsPer1k figure is the group's (shared by several campaigns with spend). */
  subsShared: boolean;
  thumbnail?: string | null;
  title?: string | null;
}

export interface QualityRow {
  key: string;
  label: string;
  leads: number;
  tier: number;
  booked: number;
  submitted: number;
  deadEnd: number;
  historyUnavailable: number;
}

export interface TrendWeek {
  key: string;
  label: string;
  from: string;
  to: string;
  spend: number;
  metaLeads: number;
  ghlLeads: number;
  submissions: number;
  partial: boolean;
}

export interface MarketingAlert {
  level: "bad" | "warn" | "info";
  label: string;
  text: string;
}

export interface UnmappedRow {
  id: string;
  name: string;
  account: string;
  status: string;
  spend: number;
  leads: number;
}

/** One connected ad account (Facebook page): the Meta side of the funnel for the range. GHL outcomes are not split by page (GHL records the campaign tag, not the page). */
export interface AccountRow {
  /** Masked id ("act_…1998"); the full id is never sent to the page. */
  masked: string;
  label: string;
  groupKey: string | null;
  groupLabel: string;
  /** Campaigns with spend in the range. */
  campaigns: number;
  /** Campaign-level insights summed over the account's campaigns. */
  meta: MetaTotals;
  /** Meta's own account-level spend for the same days (the campaigns should add up to it). */
  accountSpend: number;
  /** Share of all campaign spend in the range. */
  share: number | null;
  ctr: number | null;
  cpm: number | null;
  cpc: number | null;
  cpl: number | null;
}

export interface MarketingData {
  configured: boolean;
  enabled: boolean;
  /** The last successful Meta sync (ISO) and the earliest Meta day loaded. */
  metaAsOf: string | null;
  metaFrom: string | null;
  backfillDone: boolean;
  accounts: { id: string; masked: string; name: string; currency: string; timezone: string }[];
  rangeLabel: string;
  rangeText: string;
  prevText: string;
  partial: boolean;
  days: { since: string; until: string };
  tiles: Tile[];
  groups: GroupRow[];
  /** Mapped groups summed (the figures the tiles use). */
  mappedTotal: GroupRow;
  /** The Meta side by ad account (page), summing to the campaign spend. */
  accountRows: AccountRow[];
  /** Every group including No campaign, for the reconcile check: equals the dashboard's own totals. */
  allTotal: GhlTotals & { spend: number; metaLeads: number };
  /** Meta's own account-level spend for the range (the campaign rows should add up to it). */
  accountSpend: number;
  unmapped: UnmappedRow[];
  trend: TrendWeek[];
  tables: { campaigns: TableRow[]; adsets: TableRow[]; ads: TableRow[] };
  quality: QualityRow[];
  alerts: MarketingAlert[];
  notes: string[];
  commissionNote: string;
}

function groupRow(key: string, label: string, mapped: boolean, campaigns: number, meta: MetaTotals, ghl: GhlTotals): GroupRow {
  const trueCost = meta.spend + ghl.commission;
  return {
    key,
    label,
    mapped,
    campaigns,
    meta,
    ghl,
    trueCost,
    // Costs need spend: a campaign with GHL outcomes but no Meta spend in the range has no cost per step (shown as —), not $0.
    cpl: meta.spend > 0 ? cplOf(meta) : null,
    cplGhl: meta.spend > 0 ? div(meta.spend, ghl.leads) : null,
    cpa: meta.spend > 0 ? div(meta.spend, ghl.appointments) : null,
    cps: meta.spend > 0 ? div(meta.spend, ghl.submissions) : null,
    cpe: meta.spend > 0 ? div(meta.spend, ghl.enrollments) : null,
    cpeTrue: trueCost > 0 ? div(trueCost, ghl.enrollments) : null,
    roas: div(ghl.oppValue, meta.spend),
    subsPer1k: meta.spend > 0 ? (ghl.submissions * 1000) / meta.spend : null,
  };
}

export interface GroupsResult {
  rows: GroupRow[];
  mapped: GroupRow;
  all: MarketingData["allTotal"];
  accountSpend: number;
  unmapped: UnmappedRow[];
  /** Unmapped campaigns that sit in an account with a default campaign: always 0 unless the config is broken. */
  unmappedInConnected: number;
  accounts: AccountRow[];
  ghl: GhlByGroup;
  campaigns: Map<string, CampaignInfo>;
}

/** Spend and GHL outcomes by group for one window (the page, the tiles' prior period, the alerts and the report). */
export function groupsFor(start: Date, end: Date, cfg: MarketingConfig = marketingConfig()): GroupsResult {
  const { since, until } = dayKeysOf({ start, end });
  const campaigns = campaignIndex(cfg);
  const byCampaign = metaByObject("campaign", since, until);
  const metaByGroup = new Map<string, MetaTotals>();
  const countByGroup = new Map<string, number>();
  const metaByAccount = new Map<string, MetaTotals>();
  const countByAccount = new Map<string, number>();
  const unmapped: UnmappedRow[] = [];
  let unmappedInConnected = 0;
  const accountList = metaAccountsList();
  const accountNames = new Map(accountList.map((a) => [a.id, accountDisplay(a.id, a.name, cfg)]));
  for (const [id, t] of byCampaign) {
    const info = campaigns.get(id);
    const g = info?.group ?? null;
    const k = g ? g.key : UNMAPPED;
    metaByGroup.set(k, addMeta(metaByGroup.get(k) ?? emptyMeta(), t));
    if (t.spend > 0) countByGroup.set(k, (countByGroup.get(k) ?? 0) + 1);
    metaByAccount.set(t.accountId, addMeta(metaByAccount.get(t.accountId) ?? emptyMeta(), t));
    if (t.spend > 0) countByAccount.set(t.accountId, (countByAccount.get(t.accountId) ?? 0) + 1);
    if (!g && (t.spend > 0 || t.leads > 0)) {
      unmapped.push({ id, name: info?.name ?? id, account: accountNames.get(t.accountId) ?? maskAccountId(t.accountId), status: info?.effectiveStatus ?? "unknown", spend: t.spend, leads: t.leads });
      if (groupForAccount(t.accountId, cfg)) unmappedInConnected += 1;
    }
  }
  unmapped.sort((a, b) => b.spend - a.spend);
  const ghl = ghlByGroup(start, end, cfg);
  // A group is "mapped" when Meta campaigns can land in it (an account default or a name pattern); the others show GHL outcomes only.
  const rows: GroupRow[] = cfg.campaigns.map((g) => groupRow(g.key, g.label, isOnMeta(g, cfg), countByGroup.get(g.key) ?? 0, metaByGroup.get(g.key) ?? emptyMeta(), ghl.groups.get(g.key) ?? emptyGhl()));
  rows.push(groupRow(NO_GROUP, NO_GROUP_LABEL, false, 0, emptyMeta(), ghl.groups.get(NO_GROUP) ?? emptyGhl()));
  const mappedMeta = emptyMeta();
  const mappedGhl = emptyGhl();
  for (const r of rows.filter((x) => x.mapped)) {
    addMeta(mappedMeta, r.meta);
    mappedGhl.leads += r.ghl.leads;
    mappedGhl.appointments += r.ghl.appointments;
    mappedGhl.submissions += r.ghl.submissions;
    mappedGhl.enrollments += r.ghl.enrollments;
    mappedGhl.oppValue += r.ghl.oppValue;
    mappedGhl.commission += r.ghl.commission;
  }
  const mapped = groupRow("mapped", "All mapped campaigns", true, rows.filter((x) => x.mapped).reduce((s, x) => s + x.campaigns, 0), mappedMeta, mappedGhl);
  const unmappedMeta = metaByGroup.get(UNMAPPED) ?? emptyMeta();
  // Every row (mapped, GHL-only and No campaign) adds up to the dashboard's own totals; the Meta figures cover every campaign, mapped or not.
  const allGhl = emptyGhl();
  for (const r of rows) {
    allGhl.leads += r.ghl.leads;
    allGhl.appointments += r.ghl.appointments;
    allGhl.submissions += r.ghl.submissions;
    allGhl.enrollments += r.ghl.enrollments;
    allGhl.oppValue += r.ghl.oppValue;
    allGhl.commission += r.ghl.commission;
  }
  const all = { ...allGhl, spend: mappedMeta.spend + unmappedMeta.spend, metaLeads: mappedMeta.leads + unmappedMeta.leads };
  const accountLevel = metaByObject("account", since, until);
  const accountSpend = [...accountLevel.values()].reduce((s, t) => s + t.spend, 0);
  const accounts: AccountRow[] = accountList
    .map((a) => {
      const t = metaByAccount.get(a.id) ?? emptyMeta();
      const g = groupForAccount(a.id, cfg);
      return { masked: maskAccountId(a.id), label: accountNames.get(a.id) ?? maskAccountId(a.id), groupKey: g?.key ?? null, groupLabel: g ? g.label : "no default campaign", campaigns: countByAccount.get(a.id) ?? 0, meta: t, accountSpend: accountLevel.get(a.id)?.spend ?? 0, share: div(t.spend, all.spend), ctr: ctrOf(t), cpm: cpmOf(t), cpc: cpcOf(t), cpl: cplOf(t) };
    })
    .sort((a, b) => b.meta.spend - a.meta.spend || a.label.localeCompare(b.label));
  return { rows, mapped, all, accountSpend, unmapped, unmappedInConnected, accounts, ghl, campaigns };
}

type InfoRow = { id: string; name: string | null; status: string | null; effective_status: string | null; campaign_id: string | null; adset_id: string | null; thumbnail_url?: string | null; title?: string | null; objective?: string | null };

function tableRows(level: "campaign" | "adset" | "ad", since: string, until: string, campaigns: Map<string, CampaignInfo>, groupRows: GroupRow[]): TableRow[] {
  const db = getDb();
  const accountNames = new Map(metaAccountsList().map((a) => [a.id, accountDisplay(a.id, a.name)]));
  const by = metaByObject(level, since, until);
  const ids = [...by.keys()];
  const info = new Map<string, InfoRow>();
  const table = level === "campaign" ? "meta_campaigns" : level === "adset" ? "meta_adsets" : "meta_ads";
  const cols = level === "campaign" ? "id, name, status, effective_status, objective, NULL AS campaign_id, NULL AS adset_id" : level === "adset" ? "id, name, status, effective_status, NULL AS objective, campaign_id, NULL AS adset_id" : "id, name, status, effective_status, NULL AS objective, campaign_id, adset_id, thumbnail_url, title";
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    for (const r of db.prepare(`SELECT ${cols} FROM ${table} WHERE id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as unknown as InfoRow[]) info.set(r.id, r);
  }
  const adsetNames = level === "ad" ? new Map((db.prepare(`SELECT id, name FROM meta_adsets`).all() as unknown as { id: string; name: string | null }[]).map((r) => [r.id, r.name])) : new Map<string, string | null>();
  const groupMap = new Map(groupRows.map((g) => [g.key, g]));
  const rows: TableRow[] = [];
  for (const [id, t] of by) {
    const r = info.get(id);
    const campaignId = level === "campaign" ? id : (t.campaignId ?? r?.campaign_id ?? null);
    const c = campaignId ? campaigns.get(campaignId) : undefined;
    const g = c?.group ?? null;
    const grow = g ? groupMap.get(g.key) : undefined;
    const shared = Boolean(grow && grow.campaigns > 1);
    const adsetId = t.adsetId ?? r?.adset_id ?? "";
    rows.push({
      id,
      name: r?.name ?? id,
      parent: level === "campaign" ? (accountNames.get(t.accountId) ?? maskAccountId(t.accountId)) : level === "adset" ? (c?.name ?? campaignId ?? "—") : (adsetNames.get(adsetId) ?? adsetId ?? "—"),
      campaignName: c?.name ?? campaignId ?? "—",
      accountName: accountNames.get(t.accountId) ?? maskAccountId(t.accountId),
      status: r?.effective_status ?? r?.status ?? "unknown",
      objective: r?.objective ?? undefined,
      groupKey: g ? g.key : UNMAPPED,
      groupLabel: g ? g.label : "Unmapped",
      groupBy: c?.matchedBy ?? null,
      meta: { spend: t.spend, impressions: t.impressions, clicks: t.clicks, linkClicks: t.linkClicks, reachDays: t.reachDays, freqWeight: t.freqWeight, leads: t.leads, leadsOnsite: t.leadsOnsite, leadsOffsite: t.leadsOffsite, days: t.days },
      ctr: ctrOf(t),
      cpm: cpmOf(t),
      cpc: cpcOf(t),
      cpl: cplOf(t),
      freq: freqOf(t),
      subsPer1k: grow ? grow.subsPer1k : null,
      subsShared: shared,
      thumbnail: r?.thumbnail_url ?? null,
      title: r?.title ?? null,
    });
  }
  rows.sort((a, b) => b.meta.spend - a.meta.spend || a.name.localeCompare(b.name));
  return rows;
}

/** Weekly spend, Meta leads, GHL leads and submissions for the trend chart: the configured number of Monday-to-Sunday weeks ending with the range's last week. */
export function trendWeeks(range: DateRange, now: Date, cfg: MarketingConfig = marketingConfig()): TrendWeek[] {
  const lastDay = new Date(Math.min(range.end.getTime(), now.getTime()) - 1);
  const lastWeekStart = startOfWeek(lastDay);
  const out: TrendWeek[] = [];
  const db = getDb();
  for (let i = cfg.trend.weeks - 1; i >= 0; i--) {
    const ws = addDays(lastWeekStart, -7 * i);
    const we = addDays(ws, 7);
    const partial = we.getTime() > now.getTime();
    const end = partial ? now : we;
    const { since, until } = dayKeysOf({ start: ws, end });
    const spendRow = db.prepare(`SELECT COALESCE(SUM(spend), 0) AS spend, COALESCE(SUM(leads), 0) AS leads FROM meta_insights WHERE level = 'campaign' AND day >= ? AND day <= ?`).get(since, until) as { spend: number; leads: number };
    const ghlLeads = (db.prepare(`SELECT COUNT(*) AS c FROM contacts WHERE date_added >= ? AND date_added < ?`).get(ws.toISOString(), end.toISOString()) as { c: number }).c;
    out.push({ key: nyDayKey(ws), label: fmtRangeShort(ws, addDays(we, -1)), from: nyDayKey(ws), to: nyDayKey(addDays(we, -1)), spend: spendRow.spend, metaLeads: spendRow.leads, ghlLeads, submissions: submissionLedger(ws, end).length, partial });
  }
  return out;
}

/** Lead quality by campaign: the contacts created in the range, judged as of the last sync (tier reached, appointment booked, submitted, dead-end). */
export function qualityRows(range: DateRange, cfg: MarketingConfig = marketingConfig()): QualityRow[] {
  const leads: Lead[] = buildLeads(range);
  const dead = new Set(leadsConfig().deadEndStages.map(norm));
  const rows = new Map<string, QualityRow>();
  const row = (k: string, label: string) => {
    let r = rows.get(k);
    if (!r) {
      r = { key: k, label, leads: 0, tier: 0, booked: 0, submitted: 0, deadEnd: 0, historyUnavailable: 0 };
      rows.set(k, r);
    }
    return r;
  };
  for (const g of cfg.campaigns) row(g.key, g.label);
  row(NO_GROUP, NO_GROUP_LABEL);
  for (const l of leads) {
    const g = groupForContact(l.tags, l.sourceLabel === "Unknown" ? null : l.sourceLabel, cfg);
    const r = row(g?.key ?? NO_GROUP, g?.label ?? NO_GROUP_LABEL);
    r.leads += 1;
    const tier = l.tags.some((t) => /^tier \d+$/.test(t)) || (l.opp !== null && /^tier \d+/i.test(l.opp.stageName));
    if (tier) r.tier += 1;
    if (l.appointmentAt) r.booked += 1;
    if (l.submitted) r.submitted += 1;
    if (!l.historyAvailable) r.historyUnavailable += 1;
    if (l.lost || l.tags.includes("dnd") || l.tags.includes("unqualified") || (l.opp !== null && dead.has(norm(l.opp.stageName)))) r.deadEnd += 1;
  }
  return [...rows.values()];
}

function backfillDone(accountIds: string[]): boolean {
  if (accountIds.length === 0) return false;
  return accountIds.every((id) => {
    const raw = getState(`meta:backfill:${id}`);
    try {
      return raw ? Boolean((JSON.parse(raw) as { doneAt?: string }).doneAt) : false;
    } catch {
      return false;
    }
  });
}

export function computeMarketing(range: DateRange, now: Date, alerts: MarketingAlert[]): MarketingData {
  const cfg = marketingConfig();
  const { since, until } = dayKeysOf(range);
  const cur = groupsFor(range.start, range.end, cfg);
  const prev = groupsFor(range.prevStart, range.prevEnd, cfg);
  const m = cur.mapped;
  const p = prev.mapped;
  const stats = metaCounts();
  const accounts = metaAccountsList().map((a) => ({ id: a.id, masked: maskAccountId(a.id), name: accountDisplay(a.id, a.name, cfg), currency: a.currency ?? "USD", timezone: a.timezone ?? "—" }));
  const groupLabel = (key: string | null) => cfg.campaigns.find((g) => g.key === key)?.label ?? "no default";
  const accountsNote = cfg.accounts.length ? `Ad accounts: ${cfg.accounts.map((a) => `${a.label} (act_…${a.suffix.slice(-4)}) → ${groupLabel(a.campaign)}`).join("; ")}.` : "No ad account has a default campaign in config/marketing.json.";
  const groupsNote = cfg.campaigns.map((g) => `${g.label}: ${g.pattern ? `Meta campaign names matching /${g.pattern}/i` : isOnMeta(g, cfg) ? "its ad accounts' campaigns" : "no Meta campaigns (no ad account connected)"}; GHL tags ${g.tags.join(", ") || "—"}; sources ${g.sources.join(", ") || "—"}`).join(" · ");
  const mappedRows = cur.rows.filter((r) => r.mapped);
  const pages = cur.accounts;
  const pct = (v: number | null) => (v === null ? "" : ` (${Math.round(v * 100)}%)`);
  const byGroup = <T,>(f: (r: GroupRow) => T): T[] => (mappedRows.length > 1 ? mappedRows.map(f) : []);
  const noSpend = m.meta.spend === 0 ? "No Meta spend in the range for the mapped campaigns." : undefined;
  const money = (v: number | null) => (v === null ? "—" : usd(v));
  const tiles: Tile[] = [
    {
      key: "spend",
      title: "Spend",
      subtitle: "Meta ad spend · mapped campaigns · in period",
      format: "usd",
      value: m.meta.spend,
      prev: p.meta.spend,
      breakdown: [...pages.map((a) => ({ label: a.label, value: `${usd(a.meta.spend)}${pct(a.share)}` })), ...byGroup((r) => ({ label: r.label, value: usd(r.meta.spend) })), { label: "Unmapped campaigns (not in the tiles)", value: usd(cur.all.spend - m.meta.spend) }, { label: "Meta account total (all campaigns)", value: usd(cur.accountSpend) }],
      notes: ["Spend — the sum of the daily campaign-level insights for the campaigns mapped in config/marketing.json, over the days of the range (Meta's day is the ad account's timezone), split by ad account (page) in the details. Unmapped campaigns are listed below the funnel and left out of every tile."],
    },
    {
      key: "leads",
      title: "Leads (Meta) vs leads in GHL",
      subtitle: `Meta "${cfg.leadActionType}" results · contacts created in GHL`,
      format: "count",
      value: m.meta.leads,
      prev: p.meta.leads,
      second: { label: "in GHL", value: m.ghl.leads, prev: p.ghl.leads },
      breakdown: [...pages.map((a) => ({ label: `${a.label}: Meta leads`, value: n(a.meta.leads) })), { label: "On-Facebook form leads (Meta)", value: n(m.meta.leadsOnsite) }, { label: "Website pixel leads (Meta)", value: n(m.meta.leadsOffsite) }, ...byGroup((r) => ({ label: `${r.label}: Meta / GHL`, value: `${n(r.meta.leads)} / ${n(r.ghl.leads)}` })), { label: "GHL leads outside the mapped campaigns", value: n(cur.all.leads - m.ghl.leads) }],
      notes: [`Leads (Meta) — Meta's "${cfg.leadActionType}" action (On-Facebook forms plus website pixel leads, both lead flows), attributed by Meta's default windows (7-day click, 1-day view). Leads in GHL — contacts created in the range that carry a mapped campaign's tag or source, the same contacts as the New Leads card; a gap between the two is leads Meta counted that never reached GHL (or the reverse).`],
      drill: { which: "leads", group: "mapped" },
    },
    {
      key: "cpl",
      title: "Cost per lead",
      subtitle: "spend ÷ Meta leads · GHL leads in details",
      format: "usd",
      value: cplOf(m.meta),
      unavailableReason: noSpend ?? (m.meta.leads === 0 ? "No Meta leads in the range." : undefined),
      prev: cplOf(p.meta),
      lowerIsBetter: true,
      breakdown: [{ label: "Per lead in GHL", value: money(m.cplGhl) }, ...pages.map((a) => ({ label: `${a.label}: per Meta lead`, value: money(a.cpl) })), ...byGroup((r) => ({ label: r.label, value: money(r.cpl) }))],
      notes: ["Cost per lead — mapped spend ÷ Meta leads, by page in the details; the details also give spend ÷ leads created in GHL."],
    },
    {
      key: "cpa",
      title: "Cost per appointment",
      subtitle: "spend ÷ appointments booked (GHL)",
      format: "usd",
      value: m.cpa,
      unavailableReason: noSpend ?? (m.ghl.appointments === 0 ? "No appointment booked in the range for a mapped campaign's contact." : undefined),
      prev: p.cpa,
      lowerIsBetter: true,
      breakdown: mappedRows.map((r) => ({ label: r.label, value: `${n(r.ghl.appointments)} booked · ${money(r.cpa)}` })),
      notes: ["Appointments — bookings created in the range (by appointment id, as the Appointments Booked card counts) whose contact carries a mapped campaign's tag or source."],
      drill: { which: "appts", group: "mapped" },
    },
    {
      key: "cps",
      title: "Cost per submission",
      subtitle: "spend ÷ submissions (CA 101 + IAU App)",
      format: "usd",
      value: m.cps,
      unavailableReason: noSpend ?? (m.ghl.submissions === 0 ? "No submission in the range for a mapped campaign's contact." : undefined),
      prev: p.cps,
      lowerIsBetter: true,
      breakdown: mappedRows.map((r) => ({ label: r.label, value: `${n(r.ghl.submissions)} submitted · ${money(r.cps)}` })),
      notes: ["Submissions — the submission ledger (first CA 101 submitted or IAU App Submitted per contact, every semester) inside the range, the contact attributed by tag or source."],
      drill: { which: "subs", group: "mapped" },
    },
    {
      key: "cpe",
      title: "Cost per enrollment",
      subtitle: "spend ÷ enrollments (became won in period)",
      format: "usd",
      value: m.cpe,
      unavailableReason: noSpend ?? (m.ghl.enrollments === 0 ? "No enrollment (won) in the range for a mapped campaign's contact." : undefined),
      prev: p.cpe,
      lowerIsBetter: true,
      breakdown: mappedRows.map((r) => ({ label: r.label, value: `${n(r.ghl.enrollments)} won · ${money(r.cpe)}` })),
      notes: ["Enrollments — opportunities that became won (status = won, first transition per opportunity id) in the range in the Army CA or Veteran G.I. Bill pipeline, the contact attributed by tag or source."],
      drill: { which: "won", group: "mapped" },
    },
    {
      key: "roas",
      title: "ROAS on Opportunity Value",
      subtitle: "Opportunity Value of enrollments ÷ spend",
      format: "ratio",
      value: m.roas,
      unavailableReason: noSpend,
      prev: p.roas,
      breakdown: [{ label: "Opportunity Value (won in period)", value: usd(m.ghl.oppValue) }, ...mappedRows.map((r) => ({ label: r.label, value: `${usd(r.ghl.oppValue)} · ${r.roas === null ? "—" : `${r.roas.toFixed(2)}×`}` }))],
      notes: ["ROAS — the Opportunity Value recorded on the enrollments at the won event, divided by spend. Opportunity Value is the value GHL carries on the opportunity: not revenue, cash, or commission."],
    },
    {
      key: "trueCost",
      title: "True cost incl. rep commission",
      subtitle: "spend + estimated commission on the period's events",
      format: "usd",
      value: m.trueCost,
      prev: p.trueCost,
      lowerIsBetter: true,
      breakdown: [{ label: "Meta spend", value: usd(m.meta.spend) }, { label: "Estimated rep commission", value: usd(m.ghl.commission) }, { label: "True cost per enrollment", value: money(m.cpeTrue) }, { label: "True cost per submission", value: m.ghl.submissions > 0 ? usd(m.trueCost / m.ghl.submissions) : "—" }],
      notes: [cur.ghl.commissionNote],
    },
  ];
  const tables = { campaigns: tableRows("campaign", since, until, cur.campaigns, cur.rows), adsets: tableRows("adset", since, until, cur.campaigns, cur.rows), ads: tableRows("ad", since, until, cur.campaigns, cur.rows) };
  return {
    configured: metaConfigured(),
    enabled: cfg.enabled,
    metaAsOf: getState("meta:last_ok_at") ?? null,
    metaFrom: stats.earliestDay,
    backfillDone: backfillDone(accounts.map((a) => a.id)),
    accounts,
    rangeLabel: range.label,
    rangeText: fmtRangeShort(range.start, new Date(range.end.getTime() - 1), true),
    prevText: fmtRangeShort(range.prevStart, new Date(range.prevEnd.getTime() - 1), true),
    partial: range.partial,
    days: { since, until },
    tiles,
    groups: cur.rows,
    mappedTotal: m,
    accountRows: cur.accounts,
    allTotal: cur.all,
    accountSpend: cur.accountSpend,
    unmapped: cur.unmapped,
    trend: trendWeeks(range, now, cfg),
    tables,
    quality: qualityRows(range, cfg),
    alerts,
    notes: [
      `Campaign mapping (config/marketing.json) — ${accountsNote} A Meta campaign belongs to its ad account's default campaign, whatever its name or ad text says; in an account with no default, to the first campaign entry whose pattern matches its name, failing that to the first entry whose pattern matches the names and text of its ad sets and ads (the campaign tables say "by ad text" for those). ${groupsNote}. A contact belongs to the first campaign whose tag or source it carries, so the campaign rows plus "${NO_GROUP_LABEL}" add up to the dashboard's own totals (leads, appointments, submissions, enrollments) for the range. GHL records the campaign tag, not the page, so the page rows carry Meta figures only and GHL outcomes are not split by page.`,
      "Meta days — Meta reports each day in the ad account's timezone (America/Los_Angeles); the dashboard's range is America/New_York, so a day's spend can sit a few hours either side of the range edge. Recent days are re-read every sync because Meta revises them for up to a month as late attribution lands.",
      "Prior period — the same elapsed portion of the previous period, as on the dashboard.",
    ],
    commissionNote: cur.ghl.commissionNote,
  };
}
