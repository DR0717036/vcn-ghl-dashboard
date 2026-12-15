// Typed READ-ONLY wrappers around the Meta Marketing API edges this dashboard
// uses. Every function here is a GET (src/lib/meta/http.ts has nothing else).
// Field names verified against Meta's developer docs on 2026-12-14.

import { metaGet, type MetaResult } from "@/lib/meta/http";

export interface MetaAccount {
  id: string;
  account_id?: string;
  name?: string;
  currency?: string;
  timezone_name?: string;
  account_status?: number;
}

export interface MetaCampaign {
  id: string;
  name?: string;
  status?: string;
  effective_status?: string;
  objective?: string;
  created_time?: string;
  updated_time?: string;
  daily_budget?: string;
  lifetime_budget?: string;
}

export interface MetaAdset {
  id: string;
  name?: string;
  campaign_id?: string;
  status?: string;
  effective_status?: string;
  daily_budget?: string;
  lifetime_budget?: string;
  created_time?: string;
  updated_time?: string;
}

export interface MetaCreative {
  id?: string;
  name?: string;
  thumbnail_url?: string;
  image_url?: string;
  title?: string;
  body?: string;
}

export interface MetaAd {
  id: string;
  name?: string;
  campaign_id?: string;
  adset_id?: string;
  status?: string;
  effective_status?: string;
  created_time?: string;
  updated_time?: string;
  creative?: MetaCreative;
}

export interface ActionStat {
  action_type: string;
  value: string;
}

/** One insights row: one object (account / campaign / ad set / ad) on one day (time_increment=1). Numbers come back as strings. */
export interface InsightRow {
  account_id?: string;
  campaign_id?: string;
  campaign_name?: string;
  adset_id?: string;
  adset_name?: string;
  ad_id?: string;
  ad_name?: string;
  date_start: string;
  date_stop: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  inline_link_clicks?: string;
  reach?: string;
  frequency?: string;
  ctr?: string;
  cpm?: string;
  cpc?: string;
  actions?: ActionStat[];
  cost_per_action_type?: ActionStat[];
}

export interface Page<T> {
  data: T[];
  paging?: { cursors?: { before?: string; after?: string }; next?: string };
}

export type InsightLevel = "account" | "campaign" | "adset" | "ad";

const ENTITY_STATUSES = JSON.stringify(["ACTIVE", "PAUSED", "ARCHIVED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "WITH_ISSUES"]); // DELETED is refused by these edges (error subcode 1815001, seen 2026-12-14)
const PAGE_LIMIT = 200;

export function getAccount(actId: string): Promise<MetaResult<MetaAccount>> {
  return metaGet<MetaAccount>(actId, { fields: "id,account_id,name,currency,timezone_name,account_status" });
}

export function listCampaigns(actId: string, after?: string, withStatusFilter = true): Promise<MetaResult<Page<MetaCampaign>>> {
  return metaGet<Page<MetaCampaign>>(`${actId}/campaigns`, { fields: "id,name,status,effective_status,objective,created_time,updated_time,daily_budget,lifetime_budget", effective_status: withStatusFilter ? ENTITY_STATUSES : undefined, limit: PAGE_LIMIT, after });
}

export function listAdsets(actId: string, after?: string, withStatusFilter = true): Promise<MetaResult<Page<MetaAdset>>> {
  return metaGet<Page<MetaAdset>>(`${actId}/adsets`, { fields: "id,name,campaign_id,status,effective_status,daily_budget,lifetime_budget,created_time,updated_time", effective_status: withStatusFilter ? ENTITY_STATUSES : undefined, limit: PAGE_LIMIT, after });
}

export function listAds(actId: string, after?: string, withStatusFilter = true): Promise<MetaResult<Page<MetaAd>>> {
  return metaGet<Page<MetaAd>>(`${actId}/ads`, {
    fields: "id,name,campaign_id,adset_id,status,effective_status,created_time,updated_time,creative{id,name,thumbnail_url,image_url,title,body}",
    thumbnail_width: 256,
    thumbnail_height: 256,
    effective_status: withStatusFilter ? ENTITY_STATUSES : undefined,
    limit: PAGE_LIMIT,
    after,
  });
}

const LEVEL_FIELDS: Record<InsightLevel, string> = {
  account: "account_id",
  campaign: "account_id,campaign_id,campaign_name",
  adset: "account_id,campaign_id,campaign_name,adset_id,adset_name",
  ad: "account_id,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name",
};
const METRIC_FIELDS = "spend,impressions,clicks,inline_link_clicks,reach,frequency,ctr,cpm,cpc,actions,cost_per_action_type,date_start,date_stop";

/** Daily insights (time_increment=1) for one level over [since, until] (YYYY-MM-DD, inclusive, the account's own timezone). */
export function insights(actId: string, level: InsightLevel, since: string, until: string, after?: string): Promise<MetaResult<Page<InsightRow>>> {
  return metaGet<Page<InsightRow>>(`${actId}/insights`, {
    level,
    time_increment: 1,
    time_range: JSON.stringify({ since, until }),
    fields: `${LEVEL_FIELDS[level]},${METRIC_FIELDS}`,
    action_breakdowns: "action_type",
    limit: 500,
    after,
  });
}
