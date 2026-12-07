// Settings (owner request 2026-12-07): tabs in one page. Mapping, the former
// /mapping page, is the first tab; Access shows who may open which page
// (config/pages.json), read-only. Admins only by default (config/pages.json);
// a rep gets 404. Nothing here calls GHL.

import { requirePage } from "@/lib/guard";
import AccessPanel from "./AccessPanel";
import MappingPanel from "./MappingPanel";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const TABS = [
  { key: "mapping", label: "Mapping", href: "/settings" },
  { key: "access", label: "Access", href: "/settings?tab=access" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const tab: TabKey = first(sp.tab) === "access" ? "access" : "mapping";
  await requirePage("settings", tab === "mapping" ? "/settings" : `/settings?tab=${tab}`);
  return (
    <div className="page settings-page">
      <div className="settings-head">
        <h1>Settings</h1>
        <nav className="tabs" aria-label="Settings tabs">
          {TABS.map((t) => (
            <a key={t.key} className={`tab${t.key === tab ? " is-active" : ""}`} href={t.href} aria-current={t.key === tab ? "page" : undefined}>
              {t.label}
            </a>
          ))}
        </nav>
      </div>
      {tab === "mapping" ? <MappingPanel /> : <AccessPanel />}
    </div>
  );
}
