// "By ad" rows for the Marketing page and the "Possible duplicates" card
// (owner request 2026-12-16; docs/DECISIONS.md #107). Reads the local cache
// only: the contacts table (with the Meta ids the contacts sync stores from
// the "AD ID" / "Adset ID" / "Campaign ID" custom fields), the submission
// ledger, the won events and the Meta tables. Nothing here calls GHL or Meta.
//
// Every contact lands in exactly one row per view (src/lib/marketing/adjoin.ts:
// ad id → ad set id → campaign id → the tag/source campaign), so a view's
// Leads, Submissions and Won columns add up to the funnel's own totals;
// /api/admin/reconcile checks that. Spend is the Meta object's own spend for
// the range at the view's level; a row that is not a Meta object (a contact
// known only to a coarser level, an id Meta never sent, or the tag fallback)
// has no spend of its own and shows "—", never $0.

import { getDb } from "@/lib/db";
import type { DateRange } from "@/lib/dates";
import { wonEventsBetween } from "@/lib/commission";
import { maskAccountId } from "@/lib/meta/env";
import { metaAccountsList } from "@/lib/meta/store";
import { submissionLedger } from "@/lib/submissions";
import { joinContact, pageFromSource, rowKeyFor, type AdIndex, type Attribution, type ViewLevel } from "@/lib/marketing/adjoin";
import { groupForContact, marketingConfig, type MarketingConfig } from "@/lib/marketing/config";
import { accountDisplay, dayKeysOf, metaByObject, NO_GROUP, NO_GROUP_LABEL } from "@/lib/marketing/data";
import { findDuplicates, type DupContact, type DupPair } from "@/lib/marketing/duplicates";

export type { ViewLevel };

export interface ByAdRow {
  key: string;
  /** What the row is: a Meta ad / ad set / campaign, or the tag/source fallback ("group"). */
  level: "ad" | "adset" | "campaign" | "group";
  /** False when the deciding id is not in the Meta cache (another account, or an object Meta no longer lists): no name, no spend. */
  known: boolean;
  name: string;
  adsetName: string | null;
  campaignName: string | null;
  /** The marketing campaign (config/marketing.json) the row's contacts are tagged with; for group rows the row itself. */
  groupLabel: string | null;
  /** The Facebook page: from the contacts' GHL source ("Facebook form lead (<page>)") when present, else the ad account's label. */
  page: string | null;
  pageFrom: "source" | "account" | null;
  accountMasked: string | null;
  /** The Meta object's spend and lead results for the range; null when the row is not a Meta object at this view's level. */
  spend: number | null;
  metaLeads: number | null;
  leads: number;
  submissions: number;
  won: number;
  /** Spend per submission; null without spend or submissions. */
  cps: number | null;
  thumbnail: string | null;
  /** Why the row has no spend of its own, when it has none. */
  note: string | null;
}

export interface ByAdCoverage {
  contacts: number;
  withAdId: number;
  adsetOnly: number;
  campaignOnly: number;
  none: number;
}

export interface ByAdData {
  views: Record<ViewLevel, ByAdRow[]>;
  /** Contacts created in the range by the finest id they carry. */
  coverage: ByAdCoverage;
  /** The sums every view adds up to (the funnel's own totals). */
  totals: { leads: number; submissions: number; won: number; spend: Record<ViewLevel, number> };
}

type ContactRow = { id: string; tags: string | null; source: string | null; meta_ad_id: string | null; meta_adset_id: string | null; meta_campaign_id: string | null };
type AdInfo = { id: string; account_id: string; campaign_id: string | null; adset_id: string | null; name: string | null; thumbnail_url: string | null };
type AdsetInfo = { id: string; account_id: string; campaign_id: string | null; name: string | null };
type CampaignInfoRow = { id: string; account_id: string; name: string | null };

const CONTACT_COLS = "id, tags, source, meta_ad_id, meta_adset_id, meta_campaign_id";

function contactsIn(start: Date, end: Date): ContactRow[] {
  return getDb().prepare(`SELECT ${CONTACT_COLS} FROM contacts WHERE date_added >= ? AND date_added < ?`).all(start.toISOString(), end.toISOString()) as unknown as ContactRow[];
}

function contactsById(ids: (string | null)[]): Map<string, ContactRow> {
  const out = new Map<string, ContactRow>();
  const uniq = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  const db = getDb();
  for (let i = 0; i < uniq.length; i += 500) {
    const chunk = uniq.slice(i, i + 500);
    for (const r of db.prepare(`SELECT ${CONTACT_COLS} FROM contacts WHERE id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as unknown as ContactRow[]) out.set(r.id, r);
  }
  return out;
}

function groupKeyOf(c: ContactRow | undefined, cfg: MarketingConfig): string {
  if (!c) return NO_GROUP;
  let tags: string[] = [];
  try {
    tags = c.tags ? (JSON.parse(c.tags) as string[]) : [];
  } catch {
    tags = [];
  }
  return groupForContact(tags, c.source, cfg)?.key ?? NO_GROUP;
}

const shortId = (id: string) => (id.length > 8 ? `…${id.slice(-6)}` : id);

/** The "By ad" rows for the range, in all three views. */
export function byAdData(range: DateRange, cfg: MarketingConfig = marketingConfig()): ByAdData {
  const db = getDb();
  const { since, until } = dayKeysOf(range);
  // The Meta hierarchy (names, parents, accounts) and the spend at every level for the range.
  const ads = new Map((db.prepare(`SELECT id, account_id, campaign_id, adset_id, name, thumbnail_url FROM meta_ads`).all() as unknown as AdInfo[]).map((r) => [r.id, r]));
  const adsets = new Map((db.prepare(`SELECT id, account_id, campaign_id, name FROM meta_adsets`).all() as unknown as AdsetInfo[]).map((r) => [r.id, r]));
  const campaigns = new Map((db.prepare(`SELECT id, account_id, name FROM meta_campaigns`).all() as unknown as CampaignInfoRow[]).map((r) => [r.id, r]));
  const index: AdIndex = {
    ads: new Map([...ads.values()].map((a) => [a.id, { adsetId: a.adset_id, campaignId: a.campaign_id, accountId: a.account_id }])),
    adsets: new Map([...adsets.values()].map((a) => [a.id, { campaignId: a.campaign_id, accountId: a.account_id }])),
    campaigns: new Map([...campaigns.values()].map((c) => [c.id, { accountId: c.account_id }])),
  };
  const spendAt: Record<ViewLevel, ReturnType<typeof metaByObject>> = { ad: metaByObject("ad", since, until), adset: metaByObject("adset", since, until), campaign: metaByObject("campaign", since, until) };
  const accountNames = new Map(metaAccountsList().map((a) => [a.id, accountDisplay(a.id, a.name, cfg)]));
  const groupLabels = new Map<string, string>([...cfg.campaigns.map((g) => [g.key, g.label] as [string, string]), [NO_GROUP, NO_GROUP_LABEL]]);

  // The contacts behind each figure, joined once.
  const leads = contactsIn(range.start, range.end);
  const ledger = submissionLedger(range.start, range.end);
  const wons = wonEventsBetween(range.start, range.end);
  const others = contactsById([...ledger.map((l) => l.contactId), ...wons.map((w) => w.contactId)]);
  const attr = new Map<string, Attribution>();
  const join = (c: ContactRow | undefined): Attribution => {
    if (!c) return { level: "none", adId: null, adsetId: null, campaignId: null, accountId: null, known: false, groupKey: NO_GROUP };
    let a = attr.get(c.id);
    if (!a) {
      a = joinContact({ adId: c.meta_ad_id, adsetId: c.meta_adset_id, campaignId: c.meta_campaign_id, groupKey: groupKeyOf(c, cfg) }, index);
      attr.set(c.id, a);
    }
    return a;
  };
  const coverage: ByAdCoverage = { contacts: leads.length, withAdId: 0, adsetOnly: 0, campaignOnly: 0, none: 0 };
  for (const c of leads) {
    const a = join(c);
    if (a.level === "ad") coverage.withAdId += 1;
    else if (a.level === "adset") coverage.adsetOnly += 1;
    else if (a.level === "campaign") coverage.campaignOnly += 1;
    else coverage.none += 1;
  }

  const views = {} as Record<ViewLevel, ByAdRow[]>;
  const spendTotals = {} as Record<ViewLevel, number>;
  for (const view of ["ad", "adset", "campaign"] as ViewLevel[]) {
    const rows = new Map<string, ByAdRow & { pages: Map<string, number> }>();
    const rowFor = (a: Attribution): ByAdRow & { pages: Map<string, number> } => {
      const key = rowKeyFor(a, view);
      let r = rows.get(key);
      if (r) return r;
      const [kind, id] = key.split(":", 2) as [string, string];
      const base = { key, adsetName: null as string | null, campaignName: null as string | null, groupLabel: groupLabels.get(a.groupKey) ?? a.groupKey, page: null as string | null, pageFrom: null as ByAdRow["pageFrom"], accountMasked: a.accountId ? maskAccountId(a.accountId) : null, spend: null as number | null, metaLeads: null as number | null, leads: 0, submissions: 0, won: 0, cps: null as number | null, thumbnail: null as string | null, note: null as string | null, pages: new Map<string, number>() };
      if (kind === "group") {
        r = { ...base, level: "group", known: false, name: `${groupLabels.get(id) ?? id} · no Meta ids on the contact`, groupLabel: groupLabels.get(id) ?? id, note: "The contact carries no AD ID, Adset ID or Campaign ID; attributed by its tag or source only, so no ad-level spend." };
      } else if (kind === "ad") {
        const ad = ads.get(id);
        const as = ad?.adset_id ? adsets.get(ad.adset_id) : a.adsetId ? adsets.get(a.adsetId) : undefined;
        const cp = ad?.campaign_id ? campaigns.get(ad.campaign_id) : a.campaignId ? campaigns.get(a.campaignId) : undefined;
        const t = spendAt.ad.get(id);
        r = { ...base, level: "ad", known: Boolean(ad), name: ad ? (ad.name ?? id) : `Ad ${shortId(id)} (not in the Meta cache)`, adsetName: as?.name ?? (a.adsetId ? shortId(a.adsetId) : null), campaignName: cp?.name ?? (a.campaignId ? shortId(a.campaignId) : null), spend: t ? t.spend : ad ? 0 : null, metaLeads: t ? t.leads : ad ? 0 : null, thumbnail: ad?.thumbnail_url ?? null, note: ad ? null : "This ad id is on the contact but Meta has not sent the ad (another ad account, or deleted): no name or spend." };
      } else if (kind === "adset") {
        const as = adsets.get(id);
        const cp = as?.campaign_id ? campaigns.get(as.campaign_id) : a.campaignId ? campaigns.get(a.campaignId) : undefined;
        const t = view === "adset" ? spendAt.adset.get(id) : undefined;
        const own = view === "adset";
        r = { ...base, level: "adset", known: Boolean(as), name: as ? (as.name ?? id) : `Ad set ${shortId(id)} (not in the Meta cache)`, adsetName: as?.name ?? shortId(id), campaignName: cp?.name ?? (a.campaignId ? shortId(a.campaignId) : null), spend: own && as ? (t ? t.spend : 0) : null, metaLeads: own && as ? (t ? t.leads : 0) : null, note: !as ? "This ad set id is on the contact but Meta has not sent the ad set: no name or spend." : own ? null : "Contacts with an Adset ID but no AD ID: their spend sits under the ad set's ads above." };
        if (!own && as) r.name = `${as.name ?? id} · ad set only`;
      } else {
        const cp = campaigns.get(id);
        const t = view === "campaign" ? spendAt.campaign.get(id) : undefined;
        const own = view === "campaign";
        r = { ...base, level: "campaign", known: Boolean(cp), name: cp ? (cp.name ?? id) : `Campaign ${shortId(id)} (not in the Meta cache)`, campaignName: cp?.name ?? shortId(id), spend: own && cp ? (t ? t.spend : 0) : null, metaLeads: own && cp ? (t ? t.leads : 0) : null, note: !cp ? "This campaign id is on the contact but Meta has not sent the campaign: no name or spend." : own ? null : "Contacts with a Campaign ID but no AD ID or Adset ID: their spend sits under the campaign's ad sets and ads above." };
        if (!own && cp) r.name = `${cp.name ?? id} · campaign only`;
      }
      rows.set(key, r);
      return r;
    };
    for (const c of leads) {
      const a = join(c);
      const r = rowFor(a);
      r.leads += 1;
      const p = pageFromSource(c.source);
      if (p) r.pages.set(p, (r.pages.get(p) ?? 0) + 1);
    }
    for (const l of ledger) rowFor(join(l.contactId ? others.get(l.contactId) : undefined)).submissions += 1;
    for (const w of wons) rowFor(join(w.contactId ? others.get(w.contactId) : undefined)).won += 1;
    // Meta objects with spend in the range and no contact at all still show (spend, 0 leads).
    const level = view;
    for (const [id, t] of spendAt[level]) {
      if (t.spend <= 0) continue;
      const key = `${level}:${id}`;
      if (rows.has(key)) continue;
      const a: Attribution = { level, adId: level === "ad" ? id : null, adsetId: level === "adset" ? id : level === "ad" ? (ads.get(id)?.adset_id ?? null) : null, campaignId: level === "campaign" ? id : (level === "ad" ? ads.get(id)?.campaign_id : adsets.get(id)?.campaign_id) ?? null, accountId: t.accountId, known: true, groupKey: NO_GROUP };
      const r = rowFor(a);
      r.groupLabel = null;
      r.spend = t.spend;
      r.metaLeads = t.leads;
    }
    const list: ByAdRow[] = [...rows.values()].map((r) => {
      const { pages, ...rest } = r;
      let page: string | null = null;
      let pageFrom: ByAdRow["pageFrom"] = null;
      if (pages.size) {
        page = [...pages].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0];
        pageFrom = "source";
      } else if (rest.level !== "group") {
        const accountId = [...accountNames.keys()].find((id) => maskAccountId(id) === rest.accountMasked);
        if (accountId) {
          page = accountNames.get(accountId) ?? null;
          pageFrom = "account";
        }
      }
      return { ...rest, page, pageFrom, cps: rest.spend !== null && rest.spend > 0 && rest.submissions > 0 ? rest.spend / rest.submissions : null };
    });
    list.sort((x, y) => y.submissions - x.submissions || (y.spend ?? -1) - (x.spend ?? -1) || y.leads - x.leads || x.name.localeCompare(y.name));
    views[view] = list;
    spendTotals[view] = list.reduce((s, r) => s + (r.spend ?? 0), 0);
  }
  return { views, coverage, totals: { leads: leads.length, submissions: ledger.length, won: wons.length, spend: spendTotals } };
}

export const DUP_DAYS = 7;
export const DUP_WINDOW_MINUTES = 10;

/** Contacts created in the last 7 days that share an email or phone with another contact created within 10 minutes of them. Read-only. */
export function recentDuplicates(now: Date): DupPair[] {
  const since = new Date(now.getTime() - (DUP_DAYS * 86_400_000 + DUP_WINDOW_MINUTES * 60_000)).toISOString();
  const rows = getDb().prepare(`SELECT id, name, email, phone, date_added AS dateAdded, source FROM contacts WHERE date_added >= ?`).all(since) as unknown as DupContact[];
  return findDuplicates(rows, now, { days: DUP_DAYS, windowMinutes: DUP_WINDOW_MINUTES });
}
