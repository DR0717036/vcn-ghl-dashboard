// config/marketing.json, typed and defaulted (owner request 2026-12-14).
// Which Meta campaign belongs to which marketing campaign ("group"), which
// GHL tags and sources mark a contact as coming from it, and the sync and
// alert settings. Read on every call so an edit needs no restart.

import fs from "node:fs";
import path from "node:path";
import type { PlacementConfig } from "@/lib/marketing/placement";

export interface CampaignGroup {
  key: string;
  label: string;
  /** Case-insensitive regular expression tested against the Meta campaign name; "" = no Meta campaign maps here by name (an unconnected ad account). */
  pattern: string;
  /** GHL contact tags (lowercase) that mark a contact as coming from this campaign. */
  tags: string[];
  /** GHL contact source values (matched case-insensitively, trimmed). */
  sources: string[];
}

/** A connected ad account: named by the last digits of its act_ id (the full id lives only in .env), the Facebook page it advertises, and the campaign its Meta campaigns belong to by default. */
export interface AccountDefault {
  suffix: string;
  label: string;
  /** A key from campaigns, or null when the account has no default (its campaigns map by name or ad text only). */
  campaign: string | null;
  /** The first day (YYYY-MM-DD) of history the sync loads for this account, instead of sync.backfillMonths back; null = the months rule. */
  backfillFrom: string | null;
}

export interface MarketingConfig {
  enabled: boolean;
  apiVersion: string;
  sync: { rereadDays: number; backfillMonths: number; backfillWindowDays: number; backfillWindowsPerRun: number; rateLimitPausePct: number };
  accounts: AccountDefault[];
  campaigns: CampaignGroup[];
  leadActionType: string;
  trend: { weeks: number };
  alerts: { compareDays: number; spendUpPct: number; submissionsDownPct: number; cplSpikePct: number; notSpendingDays: number; minSpend: number };
  /** Account placement for leads without a usable Meta ad id (decision #111): page name, source / form name and tag, each → an account suffix. */
  placement: PlacementConfig;
}

const FILE = path.join(process.cwd(), "config", "marketing.json");
let cache: { mtime: number; cfg: MarketingConfig } | null = null;

const int = (v: unknown, d: number, min = 0) => (typeof v === "number" && Number.isFinite(v) && v >= min ? Math.round(v) : d);
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : d);
/** An object of string → account suffix: keys lowercased and trimmed, values reduced to their digits (at least 4), anything else dropped. */
const suffixMap = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    const key = k.trim().toLowerCase();
    if (!key || key.startsWith("_")) continue;
    const suffix = typeof val === "string" || typeof val === "number" ? String(val).replace(/\D/g, "") : "";
    if (suffix.length >= 4) out[key] = suffix;
  }
  return out;
};
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : []);

export function marketingConfig(): MarketingConfig {
  let mtime = 0;
  try {
    mtime = fs.statSync(FILE).mtimeMs;
  } catch {
    mtime = 0;
  }
  if (cache && cache.mtime === mtime) return cache.cfg;
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(fs.readFileSync(FILE, "utf8")) as Record<string, unknown>;
  } catch {
    raw = {};
  }
  const sync = (raw.sync ?? {}) as Record<string, unknown>;
  const alerts = (raw.alerts ?? {}) as Record<string, unknown>;
  const trend = (raw.trend ?? {}) as Record<string, unknown>;
  const placement = (raw.placement ?? {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const campaigns: CampaignGroup[] = (Array.isArray(raw.campaigns) ? raw.campaigns : [])
    .map((c: Record<string, unknown>) => {
      const key = typeof c.key === "string" ? c.key.trim().toLowerCase() : "";
      const pattern = typeof c.pattern === "string" ? c.pattern.trim() : "";
      if (!key || seen.has(key)) return null;
      if (pattern) {
        try {
          new RegExp(pattern, "i");
        } catch {
          return null;
        }
      }
      seen.add(key);
      return { key, label: typeof c.label === "string" && c.label.trim() ? c.label.trim() : key, pattern, tags: list(c.tags).map((t) => t.toLowerCase()), sources: list(c.sources).map((s) => s.toLowerCase()) };
    })
    .filter((c): c is CampaignGroup => c !== null);
  const accounts: AccountDefault[] = (Array.isArray(raw.accounts) ? raw.accounts : [])
    .map((a: Record<string, unknown>) => {
      const suffix = typeof a.suffix === "string" || typeof a.suffix === "number" ? String(a.suffix).replace(/\D/g, "") : "";
      if (suffix.length < 4) return null;
      const campaign = typeof a.campaign === "string" && a.campaign.trim() ? a.campaign.trim().toLowerCase() : null;
      const backfillFrom = typeof a.backfillFrom === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.backfillFrom.trim()) && !Number.isNaN(Date.parse(a.backfillFrom.trim())) ? a.backfillFrom.trim() : null;
      return { suffix, label: typeof a.label === "string" && a.label.trim() ? a.label.trim() : `act_…${suffix.slice(-4)}`, campaign: campaign && campaigns.some((c) => c.key === campaign) ? campaign : null, backfillFrom };
    })
    .filter((a): a is AccountDefault => a !== null);
  const cfg: MarketingConfig = {
    enabled: raw.enabled !== false,
    apiVersion: typeof raw.apiVersion === "string" && /^v\d+\.\d+$/.test(raw.apiVersion) ? raw.apiVersion : "v27.0",
    sync: {
      rereadDays: int(sync.rereadDays, 3, 1),
      backfillMonths: int(sync.backfillMonths, 12, 1),
      backfillWindowDays: Math.min(90, int(sync.backfillWindowDays, 31, 7)),
      backfillWindowsPerRun: int(sync.backfillWindowsPerRun, 6, 1),
      rateLimitPausePct: int(sync.rateLimitPausePct, 90, 10),
    },
    accounts,
    campaigns,
    leadActionType: typeof raw.leadActionType === "string" && raw.leadActionType.trim() ? raw.leadActionType.trim() : "lead",
    trend: { weeks: Math.min(52, int(trend.weeks, 12, 4)) },
    alerts: {
      compareDays: int(alerts.compareDays, 7, 1),
      spendUpPct: num(alerts.spendUpPct, 20),
      submissionsDownPct: num(alerts.submissionsDownPct, 20),
      cplSpikePct: num(alerts.cplSpikePct, 50),
      notSpendingDays: int(alerts.notSpendingDays, 2, 1),
      minSpend: num(alerts.minSpend, 50),
    },
    placement: { pages: suffixMap(placement.pages), sources: suffixMap(placement.sources), tags: suffixMap(placement.tags) },
  };
  cache = { mtime, cfg };
  return cfg;
}

/** The group a Meta campaign name belongs to (first matching non-empty pattern), or null when unmapped. */
export function groupForCampaignName(name: string | null | undefined, cfg = marketingConfig()): CampaignGroup | null {
  if (!name) return null;
  for (const g of cfg.campaigns) if (g.pattern && new RegExp(g.pattern, "i").test(name)) return g;
  return null;
}

/** The config entry for an ad account (act_<digits>), matched by the last digits of its id; null when the account is not in config/marketing.json. */
export function accountConfig(accountId: string, cfg = marketingConfig()): AccountDefault | null {
  const digits = accountId.replace(/^act_/, "");
  return cfg.accounts.find((a) => digits.endsWith(a.suffix)) ?? null;
}

/** The default group for every Meta campaign in an ad account, or null when the account has none. */
export function groupForAccount(accountId: string, cfg = marketingConfig()): CampaignGroup | null {
  const key = accountConfig(accountId, cfg)?.campaign ?? null;
  return key ? (cfg.campaigns.find((g) => g.key === key) ?? null) : null;
}

/** True when Meta campaigns can map to this group: it is some account's default or has a name pattern. Groups with neither show GHL outcomes only ("no ad account connected"). */
export function isOnMeta(g: CampaignGroup, cfg = marketingConfig()): boolean {
  return Boolean(g.pattern) || cfg.accounts.some((a) => a.campaign === g.key);
}

/** The group a GHL contact belongs to by its tags (lowercase) or source, first match in config order; null = no campaign. */
export function groupForContact(tags: string[], source: string | null | undefined, cfg = marketingConfig()): CampaignGroup | null {
  const src = (source ?? "").trim().toLowerCase();
  for (const g of cfg.campaigns) {
    if (g.tags.some((t) => tags.includes(t))) return g;
    if (src && g.sources.includes(src)) return g;
  }
  return null;
}
