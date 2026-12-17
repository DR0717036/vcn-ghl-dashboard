// The dashboard's pages and who may open them (owner request 2026-12-07,
// with the left sidebar). One registry drives the sidebar, the request
// gate in src/proxy.ts and the page guards (src/lib/guard.ts requirePage):
//   dashboard  /        (admins: the scorecard; reps: their own page at /me)
//   marketing  /marketing
//   training   /training
//   askAi      /ask-ai
//   invoices   /invoices  (also behind INVOICES_ENABLED, src/lib/features.ts)
//   settings   /settings  (the former Mapping page is its first tab; /mapping redirects)
// Admins may open everything. What a rep may open comes from
// config/pages.json (roles per page, plus extra sign-in addresses), read on
// every request with a modification-time check so the owner can grant a
// rep a page without a restart. A page a rep may not open answers 404.
// Server-only and safe for src/proxy.ts: files only, no database.

import fs from "node:fs";
import path from "node:path";
import type { Section, SectionIconName } from "@/app/sections";
import { invoicesEnabled } from "@/lib/features";
import type { Role } from "@/lib/users";

const FILE = path.join(process.cwd(), "config", "pages.json");

export type PageKey = "dashboard" | "marketing" | "training" | "askAi" | "invoices" | "settings";

export interface PageDef {
  key: PageKey;
  label: string;
  /** The page's address (the dashboard's is / for admins and /me for reps). */
  path: string;
  icon: SectionIconName;
  /** One line for the sidebar tooltip and the Settings › Access table. */
  desc: string;
}

export const PAGES: PageDef[] = [
  { key: "dashboard", label: "Dashboard", path: "/", icon: "dashboard", desc: "The scorecard (admins) or your own dashboard (reps), section by section" },
  { key: "marketing", label: "Marketing", path: "/marketing", icon: "marketing", desc: "Meta ads: spend, cost per lead, appointment, submission and enrollment, ROAS, campaign tables, lead quality and alerts" },
  { key: "training", label: "Training", path: "/training", icon: "training", desc: "Training material for the sales team" },
  { key: "askAi", label: "Ask AI", path: "/ask-ai", icon: "askai", desc: "CMO mode: recommend-only marketing advice from the Marketing page's numbers, and free-form questions" },
  { key: "invoices", label: "Invoices", path: "/invoices", icon: "invoices", desc: "Payroll: attendance and invoices (admins see every rep's, a rep their own)" },
  { key: "settings", label: "Settings", path: "/settings", icon: "settings", desc: "Mapping (what the GHL account contains and how it is read) and who may open which page" },
];

export const pageDef = (key: PageKey): PageDef => PAGES.find((p) => p.key === key)!;

/** The page a request path belongs to, or null for anything else (API routes, unknown paths). */
export function pageForPath(pathname: string): PageKey | null {
  if (pathname === "/" || pathname === "/me" || pathname.startsWith("/me/")) return "dashboard";
  if (pathname === "/mapping" || pathname.startsWith("/mapping/")) return "settings";
  if (pathname === "/denied") return "dashboard"; // the 404 route src/proxy.ts rewrites refused pages to; open to everyone, always answers 404
  for (const p of PAGES) {
    if (p.key === "dashboard") continue;
    if (pathname === p.path || pathname.startsWith(p.path + "/")) return p.key;
  }
  return null;
}

interface PageAccess {
  roles: Set<Role>;
  emails: Set<string>;
}

/** Built-in access when a page is missing from config/pages.json. */
const DEFAULT_ROLES: Record<PageKey, Role[]> = {
  dashboard: ["admin", "rep"],
  marketing: ["admin"],
  training: ["admin", "rep"],
  askAi: ["admin"],
  invoices: ["admin", "rep"],
  settings: ["admin"],
};

const norm = (e: string) => e.trim().toLowerCase();
let cache: { mtimeMs: number; access: Map<PageKey, PageAccess> } | null = null;

function accessConfig(): Map<PageKey, PageAccess> {
  let mtimeMs = -1;
  try {
    mtimeMs = fs.statSync(FILE).mtimeMs;
  } catch {
    /* no file: built-in defaults */
  }
  if (cache && cache.mtimeMs === mtimeMs) return cache.access;
  let raw: { pages?: Record<string, { roles?: unknown; emails?: unknown }> } = {};
  if (mtimeMs >= 0) {
    try {
      raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
    } catch {
      raw = {};
    }
  }
  const access = new Map<PageKey, PageAccess>();
  for (const p of PAGES) {
    const entry = raw.pages?.[p.key];
    const roles = Array.isArray(entry?.roles) ? entry.roles.filter((r): r is Role => r === "admin" || r === "rep") : DEFAULT_ROLES[p.key];
    const emails = Array.isArray(entry?.emails) ? entry.emails.filter((e): e is string => typeof e === "string").map(norm).filter(Boolean) : [];
    access.set(p.key, { roles: new Set(roles), emails: new Set(emails) });
  }
  cache = { mtimeMs, access };
  return access;
}

/** The signed-in person as the access rules see them. */
export interface Viewer {
  role: Role;
  email: string;
}

/** May this person open the page? Admins always may; a rep when the page's roles include rep or its emails include their address. Invoices also needs the feature switch. */
export function mayOpenPage(key: PageKey, viewer: Viewer): boolean {
  if (key === "invoices" && !invoicesEnabled()) return false;
  if (viewer.role === "admin") return true;
  if (key === "dashboard") return true;
  const a = accessConfig().get(key);
  if (!a) return false;
  return a.roles.has(viewer.role) || a.emails.has(norm(viewer.email));
}

/** One sidebar entry. */
export interface NavPage {
  key: PageKey;
  label: string;
  href: string;
  icon: SectionIconName;
  desc: string;
}

/** The pages this person's sidebar lists, in the owner's order. */
export function navPagesFor(viewer: Viewer): NavPage[] {
  return PAGES.filter((p) => mayOpenPage(p.key, viewer)).map((p) => ({
    key: p.key,
    label: p.label,
    href: p.key === "dashboard" ? (viewer.role === "rep" ? "/me" : "/") : p.path,
    icon: p.icon,
    desc: p.desc,
  }));
}

/** A row of the Settings › Access table. */
export interface AccessRow {
  key: PageKey;
  label: string;
  path: string;
  desc: string;
  roles: Role[];
  emails: string[];
  /** For the invoices page: whether INVOICES_ENABLED is on. */
  featureOn: boolean | null;
}

export function accessTable(): AccessRow[] {
  const access = accessConfig();
  return PAGES.map((p) => {
    const a = access.get(p.key)!;
    return { key: p.key, label: p.label, path: p.path, desc: p.desc, roles: [...a.roles], emails: [...a.emails].sort(), featureOn: p.key === "invoices" ? invoicesEnabled() : null };
  });
}

/** The localStorage key that remembers whether this person collapsed the sidebar: per role and account, never the address itself. */
export function sidebarStorageKey(viewer: Viewer & { repUserId?: string | null }): string {
  let h = 5381;
  for (const ch of norm(viewer.email)) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return `vcn-sidebar:${viewer.role}:${viewer.repUserId ?? h.toString(36)}`;
}

/** The section lists the Dashboard entry expands to; re-exported here so the layout has one import. */
export type { Section };
