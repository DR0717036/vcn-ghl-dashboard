// Settings for the Google Sheets tracker cross-check (config/tracker-sheets.json).
// Re-read when the file changes on disk, so the owner can map a new tab or
// change the alert recipients without restarting the server. Server-only.

import fs from "node:fs";
import path from "node:path";

const FILE = path.join(process.cwd(), "config", "tracker-sheets.json");

export interface TrackerAlertsConfig {
  enabled: boolean;
  sendTime: { hour: number; minute: number };
  catchUpHours: number;
  recipients: string[];
  from: { name: string; address: string };
  subject: string;
}

export interface TrackerConfig {
  enabled: boolean;
  /** The published-to-web address of the whole tracker (…/pubhtml). */
  publishedUrl: string;
  /** Tab name → the rep's GHL user id. */
  tabs: Record<string, string>;
  /** Tabs that are not a current rep's log; never compared, never flagged. */
  ignoredTabs: string[];
  /** Sheet Pipeline Stage values that mean the row is not a submission (compared ignoring case). */
  notLoggedStages: string[];
  dateToleranceDays: number;
  alerts: TrackerAlertsConfig;
}

let cache: { mtimeMs: number; cfg: TrackerConfig } | null = null;

const int = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
const str = (v: unknown, d: string) => (typeof v === "string" && v.trim() ? v.trim() : d);
const emails = (v: unknown): string[] =>
  (Array.isArray(v) ? v : []).filter((e): e is string => typeof e === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim())).map((e) => e.trim().toLowerCase());

export function trackerConfig(): TrackerConfig {
  const mtimeMs = fs.statSync(FILE).mtimeMs;
  if (cache && cache.mtimeMs === mtimeMs) return cache.cfg;
  const raw = JSON.parse(fs.readFileSync(FILE, "utf8")) as Record<string, unknown>;
  const al = (raw.alerts ?? {}) as Record<string, unknown>;
  const st = (al.sendTime ?? {}) as Record<string, unknown>;
  const from = (al.from ?? {}) as Record<string, unknown>;
  const tabs: Record<string, string> = {};
  for (const [k, v] of Object.entries((raw.tabs ?? {}) as Record<string, unknown>)) if (typeof v === "string" && v.trim()) tabs[k.trim()] = v.trim();
  const cfg: TrackerConfig = {
    enabled: raw.enabled === true,
    publishedUrl: str(raw.publishedUrl, ""),
    tabs,
    ignoredTabs: (Array.isArray(raw.ignoredTabs) ? raw.ignoredTabs : []).filter((x): x is string => typeof x === "string").map((x) => x.trim()),
    notLoggedStages: (Array.isArray(raw.notLoggedStages) ? raw.notLoggedStages : []).filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim().toLowerCase()),
    dateToleranceDays: int(raw.dateToleranceDays, 0, 31, 3),
    alerts: {
      enabled: al.enabled === true,
      sendTime: { hour: int(st.hour, 0, 23, 19), minute: int(st.minute, 0, 59, 0) },
      catchUpHours: int(al.catchUpHours, 0, 23, 4),
      recipients: emails(al.recipients),
      from: { name: str(from.name, "VCN Sales Dashboard"), address: str(from.address, "") },
      subject: str(al.subject, "VCN Tracker vs dashboard · {date}"),
    },
  };
  cache = { mtimeMs, cfg };
  return cfg;
}
