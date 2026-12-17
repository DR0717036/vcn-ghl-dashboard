// The Meta cache tables (src/lib/db.ts): typed upserts used by the sync and
// the row shapes the Marketing page reads. Reads the local cache only.

import type { DatabaseSync } from "node:sqlite";
import { getDb } from "@/lib/db";
import { leadFormOf, type InsightLevel, type InsightRow, type MetaAccount, type MetaAd, type MetaAdset, type MetaCampaign } from "@/lib/meta/read";

export interface InsightDaily {
  level: InsightLevel;
  objectId: string;
  day: string;
  accountId: string;
  campaignId: string | null;
  adsetId: string | null;
  adId: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  linkClicks: number;
  reach: number;
  frequency: number | null;
  leads: number;
  leadsOnsite: number;
  leadsOffsite: number;
  actions: Record<string, number>;
}

const num = (v: string | number | undefined | null): number => {
  const x = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};
const budget = (v: string | undefined): number | null => (v === undefined || v === null || v === "" ? null : num(v) / 100); // Meta budgets are in cents

/** One Meta insights row → the stored daily row. `leadType` is the configured lead action type. */
export function toDaily(level: InsightLevel, accountId: string, r: InsightRow, leadType: string): InsightDaily | null {
  const objectId = level === "account" ? accountId : level === "campaign" ? r.campaign_id : level === "adset" ? r.adset_id : r.ad_id;
  if (!objectId || !r.date_start) return null;
  const actions: Record<string, number> = {};
  for (const a of r.actions ?? []) if (a.action_type) actions[a.action_type] = num(a.value);
  return {
    level,
    objectId,
    day: r.date_start,
    accountId,
    campaignId: r.campaign_id ?? null,
    adsetId: r.adset_id ?? null,
    adId: r.ad_id ?? null,
    spend: num(r.spend),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    linkClicks: num(r.inline_link_clicks),
    reach: num(r.reach),
    frequency: r.frequency === undefined ? null : num(r.frequency),
    leads: actions[leadType] ?? 0,
    leadsOnsite: actions["onsite_conversion.lead_grouped"] ?? 0,
    leadsOffsite: actions["offsite_conversion.fb_pixel_lead"] ?? 0,
    actions,
  };
}

function tx(db: DatabaseSync, fn: () => void): void {
  db.exec("BEGIN");
  try {
    fn();
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // nothing to roll back
    }
    throw e;
  }
}

export function upsertAccount(a: MetaAccount, actId: string, now: string): void {
  getDb()
    .prepare(`INSERT INTO meta_accounts (id, name, currency, timezone, account_status, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, currency = excluded.currency, timezone = excluded.timezone, account_status = excluded.account_status, last_seen_at = excluded.last_seen_at`)
    .run(actId, a.name ?? null, a.currency ?? null, a.timezone_name ?? null, a.account_status ?? null, now);
}

export function upsertCampaigns(actId: string, list: MetaCampaign[], now: string): void {
  const db = getDb();
  const up = db.prepare(`INSERT INTO meta_campaigns (id, account_id, name, status, effective_status, objective, created_time, updated_time, daily_budget, lifetime_budget, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET account_id = excluded.account_id, name = excluded.name, status = excluded.status, effective_status = excluded.effective_status, objective = excluded.objective,
      created_time = excluded.created_time, updated_time = excluded.updated_time, daily_budget = excluded.daily_budget, lifetime_budget = excluded.lifetime_budget, last_seen_at = excluded.last_seen_at`);
  tx(db, () => {
    for (const c of list) up.run(c.id, actId, c.name ?? null, c.status ?? null, c.effective_status ?? null, c.objective ?? null, c.created_time ?? null, c.updated_time ?? null, budget(c.daily_budget), budget(c.lifetime_budget), now);
  });
}

export function upsertAdsets(actId: string, list: MetaAdset[], now: string): void {
  const db = getDb();
  const up = db.prepare(`INSERT INTO meta_adsets (id, account_id, campaign_id, name, status, effective_status, daily_budget, lifetime_budget, created_time, updated_time, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET account_id = excluded.account_id, campaign_id = excluded.campaign_id, name = excluded.name, status = excluded.status, effective_status = excluded.effective_status,
      daily_budget = excluded.daily_budget, lifetime_budget = excluded.lifetime_budget, created_time = excluded.created_time, updated_time = excluded.updated_time, last_seen_at = excluded.last_seen_at`);
  tx(db, () => {
    for (const s of list) up.run(s.id, actId, s.campaign_id ?? null, s.name ?? null, s.status ?? null, s.effective_status ?? null, budget(s.daily_budget), budget(s.lifetime_budget), s.created_time ?? null, s.updated_time ?? null, now);
  });
}

export function upsertAds(actId: string, list: MetaAd[], now: string): void {
  const db = getDb();
  const up = db.prepare(`INSERT INTO meta_ads (id, account_id, campaign_id, adset_id, name, status, effective_status, creative_id, creative_name, thumbnail_url, image_url, title, body, created_time, updated_time, last_seen_at, lead_form_id, cta_type, page_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET account_id = excluded.account_id, campaign_id = excluded.campaign_id, adset_id = excluded.adset_id, name = excluded.name, status = excluded.status, effective_status = excluded.effective_status,
      creative_id = excluded.creative_id, creative_name = excluded.creative_name, thumbnail_url = excluded.thumbnail_url, image_url = excluded.image_url, title = excluded.title, body = excluded.body,
      created_time = excluded.created_time, updated_time = excluded.updated_time, last_seen_at = excluded.last_seen_at, lead_form_id = excluded.lead_form_id, cta_type = excluded.cta_type, page_id = excluded.page_id`);
  tx(db, () => {
    for (const a of list) up.run(a.id, actId, a.campaign_id ?? null, a.adset_id ?? null, a.name ?? null, a.status ?? null, a.effective_status ?? null, a.creative?.id ?? null, a.creative?.name ?? null, a.creative?.thumbnail_url ?? null, a.creative?.image_url ?? null, a.creative?.title ?? null, a.creative?.body ?? null, a.created_time ?? null, a.updated_time ?? null, now, leadFormOf(a.creative).formId, leadFormOf(a.creative).ctaType, leadFormOf(a.creative).pageId);
  });
}

/** Names seen on insights rows for objects the entity lists did not return (deleted campaigns keep reporting history). */
export function upsertNamesFromInsights(actId: string, rows: InsightRow[], now: string): void {
  const db = getDb();
  const c = db.prepare(`INSERT INTO meta_campaigns (id, account_id, name, last_seen_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = COALESCE(meta_campaigns.name, excluded.name)`);
  const s = db.prepare(`INSERT INTO meta_adsets (id, account_id, campaign_id, name, last_seen_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = COALESCE(meta_adsets.name, excluded.name), campaign_id = COALESCE(meta_adsets.campaign_id, excluded.campaign_id)`);
  const a = db.prepare(`INSERT INTO meta_ads (id, account_id, campaign_id, adset_id, name, last_seen_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = COALESCE(meta_ads.name, excluded.name), campaign_id = COALESCE(meta_ads.campaign_id, excluded.campaign_id), adset_id = COALESCE(meta_ads.adset_id, excluded.adset_id)`);
  tx(db, () => {
    for (const r of rows) {
      if (r.campaign_id) c.run(r.campaign_id, actId, r.campaign_name ?? null, now);
      if (r.adset_id) s.run(r.adset_id, actId, r.campaign_id ?? null, r.adset_name ?? null, now);
      if (r.ad_id) a.run(r.ad_id, actId, r.campaign_id ?? null, r.adset_id ?? null, r.ad_name ?? null, now);
    }
  });
}

/** Store daily rows for one level and window; a day re-read replaces its earlier row (Meta revises recent days). */
export function upsertInsights(rows: InsightDaily[], now: string): number {
  if (rows.length === 0) return 0;
  const db = getDb();
  const up = db.prepare(`INSERT INTO meta_insights (level, object_id, day, account_id, campaign_id, adset_id, ad_id, spend, impressions, clicks, link_clicks, reach, frequency, leads, leads_onsite, leads_offsite, actions, fetched_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(level, object_id, day) DO UPDATE SET account_id = excluded.account_id, campaign_id = excluded.campaign_id, adset_id = excluded.adset_id, ad_id = excluded.ad_id, spend = excluded.spend, impressions = excluded.impressions,
      clicks = excluded.clicks, link_clicks = excluded.link_clicks, reach = excluded.reach, frequency = excluded.frequency, leads = excluded.leads, leads_onsite = excluded.leads_onsite, leads_offsite = excluded.leads_offsite, actions = excluded.actions, fetched_at = excluded.fetched_at`);
  tx(db, () => {
    for (const r of rows) up.run(r.level, r.objectId, r.day, r.accountId, r.campaignId, r.adsetId, r.adId, r.spend, r.impressions, r.clicks, r.linkClicks, r.reach, r.frequency, r.leads, r.leadsOnsite, r.leadsOffsite, JSON.stringify(r.actions), now);
  });
  return rows.length;
}

/** Counts for the Mapping page. */
export function metaCounts(): { accounts: number; campaigns: number; adsets: number; ads: number; insightRows: number; earliestDay: string | null; latestDay: string | null } {
  const db = getDb();
  const one = (sql: string) => (db.prepare(sql).get() as { c: number }).c;
  const span = db.prepare(`SELECT MIN(day) AS lo, MAX(day) AS hi FROM meta_insights`).get() as { lo: string | null; hi: string | null };
  return { accounts: one(`SELECT COUNT(*) AS c FROM meta_accounts`), campaigns: one(`SELECT COUNT(*) AS c FROM meta_campaigns`), adsets: one(`SELECT COUNT(*) AS c FROM meta_adsets`), ads: one(`SELECT COUNT(*) AS c FROM meta_ads`), insightRows: one(`SELECT COUNT(*) AS c FROM meta_insights`), earliestDay: span.lo, latestDay: span.hi };
}

export interface MetaAccountRow {
  id: string;
  name: string | null;
  currency: string | null;
  timezone: string | null;
  account_status: number | null;
  last_seen_at: string;
}
export function metaAccountsList(): MetaAccountRow[] {
  return getDb().prepare(`SELECT id, name, currency, timezone, account_status, last_seen_at FROM meta_accounts ORDER BY name`).all() as unknown as MetaAccountRow[];
}

// ---- lead forms behind the ads (decision #116) -------------------------------------------------------

/** Form ids among the ads just read that have never been checked, or not within `staleDays`. */
export function leadFormsToCheck(formIds: Iterable<string>, now: string, staleDays = 7): string[] {
  const ids = [...new Set([...formIds].filter(Boolean))];
  if (ids.length === 0) return [];
  const db = getDb();
  const cutoff = new Date(Date.parse(now) - staleDays * 86_400_000).toISOString();
  const seen = new Map((db.prepare(`SELECT id, checked_at FROM meta_lead_forms WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids) as unknown as { id: string; checked_at: string }[]).map((r) => [r.id, r.checked_at]));
  return ids.filter((id) => !seen.has(id) || (seen.get(id) as string) < cutoff);
}

/** Record what Meta said about a lead form: its name and status when readable, else the error (the ads token lacks the page permission). */
export function upsertLeadForm(id: string, form: { name: string | null; status: string | null; locale: string | null } | null, error: string | null, now: string): void {
  getDb()
    .prepare(
      `INSERT INTO meta_lead_forms (id, name, status, locale, error, checked_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = COALESCE(excluded.name, meta_lead_forms.name), status = COALESCE(excluded.status, meta_lead_forms.status), locale = COALESCE(excluded.locale, meta_lead_forms.locale), error = excluded.error, checked_at = excluded.checked_at`,
    )
    .run(id, form?.name ?? null, form?.status ?? null, form?.locale ?? null, error, now);
}

export interface LeadFormAdRow {
  accountId: string;
  campaignId: string | null;
  campaignName: string | null;
  campaignStatus: string | null;
  adId: string;
  adName: string | null;
  adStatus: string | null;
  ctaType: string | null;
  pageId: string | null;
  formId: string | null;
  formName: string | null;
  formStatus: string | null;
  formError: string | null;
  formCheckedAt: string | null;
}

/** Ads of active campaigns (and every campaign named like a test) with the lead form their creative points at and what Meta said about it, for Settings › Mapping. */
export function leadFormAdRows(): LeadFormAdRow[] {
  return getDb()
    .prepare(
      `SELECT a.account_id AS accountId, a.campaign_id AS campaignId, c.name AS campaignName, c.effective_status AS campaignStatus, a.id AS adId, a.name AS adName, a.effective_status AS adStatus,
              a.cta_type AS ctaType, a.page_id AS pageId, a.lead_form_id AS formId, f.name AS formName, f.status AS formStatus, f.error AS formError, f.checked_at AS formCheckedAt
         FROM meta_ads a LEFT JOIN meta_campaigns c ON c.id = a.campaign_id LEFT JOIN meta_lead_forms f ON f.id = a.lead_form_id
        WHERE a.effective_status = 'ACTIVE' OR c.effective_status = 'ACTIVE' OR c.name LIKE 'LG Test%'
        ORDER BY c.name, a.name, a.id`,
    )
    .all() as unknown as LeadFormAdRow[];
}
