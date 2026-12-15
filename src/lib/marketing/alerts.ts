// Marketing alerts (config/marketing.json "alerts"): computed from the stored
// Meta insights and the GHL cache, shown on the Marketing page and in the
// Sunday report's Marketing section. Each compares the last compareDays days
// (ending yesterday, so Meta's late attribution has mostly landed) with the
// same number of days before them. Nothing here calls Meta or GHL.

import { getDb, getState } from "@/lib/db";
import { addDays, fmtDateTime, nyDayKey, parseNyDay } from "@/lib/dates";
import { marketingConfig, type MarketingConfig } from "@/lib/marketing/config";
import { accountDisplay, groupsFor, usd, n, type MarketingAlert } from "@/lib/marketing/data";
import { describeMetaEnv, maskAccountId, metaConfigured } from "@/lib/meta/env";
import { metaAccountsList } from "@/lib/meta/store";

const pct = (now: number, before: number): number | null => (before > 0 ? ((now - before) / before) * 100 : null);
const pctText = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(Math.round(v))}%`;

export function computeMarketingAlerts(now: Date, cfg: MarketingConfig = marketingConfig()): MarketingAlert[] {
  const alerts: MarketingAlert[] = [];
  if (!metaConfigured()) {
    alerts.push({ level: "warn", label: "Meta not configured", text: "META_ACCESS_TOKEN and META_AD_ACCOUNT_IDS are not set, so no Meta spend or leads are loaded." });
    return alerts;
  }
  if (!cfg.enabled) {
    alerts.push({ level: "info", label: "Meta sync disabled", text: "config/marketing.json has enabled: false; spend and leads are as of the last run." });
  }
  const lastOk = getState("meta:last_ok_at");
  if (!lastOk) alerts.push({ level: "warn", label: "Meta sync", text: "No Meta sync has completed yet; spend and Meta leads are unavailable." });
  else if (now.getTime() - Date.parse(lastOk) > 2 * 3_600_000) alerts.push({ level: "warn", label: "Meta sync", text: `The last successful Meta sync was ${fmtDateTime(lastOk)}; spend and Meta leads may be behind. See Settings › Mapping.` });
  const paused = getState("meta:paused_until");
  if (paused && Date.parse(paused) > now.getTime()) alerts.push({ level: "info", label: "Meta rate limit", text: `The Meta sync is paused until ${fmtDateTime(paused)} because Meta's usage limit was reached; it resumes by itself.` });

  // The two windows: [yesterday − (d−1), yesterday] and the d days before.
  const d = cfg.alerts.compareDays;
  const todayKey = nyDayKey(now);
  const yesterday = addDays(parseNyDay(todayKey) as Date, -1);
  const curStart = addDays(yesterday, -(d - 1));
  const curEnd = addDays(yesterday, 1);
  const prevStart = addDays(curStart, -d);
  const cur = groupsFor(curStart, curEnd, cfg);
  const prev = groupsFor(prevStart, curStart, cfg);
  const windowText = `${nyDayKey(curStart)} to ${nyDayKey(yesterday)} vs the ${n(d)} days before`;
  // submissions = null for a page (ad account): GHL does not split outcomes by page, so only the Meta-side tests apply.
  const judge = (label: string, c: { spend: number; submissions: number | null; leads: number }, p: { spend: number; submissions: number | null; leads: number }) => {
    if (c.spend < cfg.alerts.minSpend && p.spend < cfg.alerts.minSpend) return;
    const spendChange = pct(c.spend, p.spend);
    const subsChange = c.submissions !== null && p.submissions !== null ? pct(c.submissions, p.submissions) : null;
    if (spendChange !== null && subsChange !== null && spendChange >= cfg.alerts.spendUpPct && subsChange <= -cfg.alerts.submissionsDownPct) {
      alerts.push({ level: "bad", label: "Spend up, submissions down", text: `${label}: spend ${pctText(spendChange)} (${usd(p.spend)} → ${usd(c.spend)}) while submissions ${pctText(subsChange)} (${n(p.submissions ?? 0)} → ${n(c.submissions ?? 0)}), ${windowText}.` });
    }
    const cplNow = c.leads > 0 ? c.spend / c.leads : null;
    const cplBefore = p.leads > 0 ? p.spend / p.leads : null;
    if (cplNow !== null && cplBefore !== null) {
      const cplChange = pct(cplNow, cplBefore);
      if (cplChange !== null && cplChange >= cfg.alerts.cplSpikePct) alerts.push({ level: "warn", label: "Cost per lead spike", text: `${label}: cost per Meta lead ${pctText(cplChange)} (${usd(cplBefore)} → ${usd(cplNow)}; ${n(p.leads)} → ${n(c.leads)} leads on ${usd(p.spend)} → ${usd(c.spend)}), ${windowText}.` });
    } else if (cplBefore !== null && c.spend >= cfg.alerts.minSpend && c.leads === 0) {
      alerts.push({ level: "warn", label: "No leads on spend", text: `${label}: ${usd(c.spend)} spent with no Meta lead, ${windowText}.` });
    }
  };
  judge("All mapped campaigns", { spend: cur.mapped.meta.spend, submissions: cur.mapped.ghl.submissions, leads: cur.mapped.meta.leads }, { spend: prev.mapped.meta.spend, submissions: prev.mapped.ghl.submissions, leads: prev.mapped.meta.leads });
  if (cur.rows.filter((r) => r.mapped).length > 1) {
    for (const g of cur.rows.filter((r) => r.mapped)) {
      const p = prev.rows.find((r) => r.key === g.key);
      if (p) judge(g.label, { spend: g.meta.spend, submissions: g.ghl.submissions, leads: g.meta.leads }, { spend: p.meta.spend, submissions: p.ghl.submissions, leads: p.meta.leads });
    }
  }
  // Each page (ad account) on the Meta side: cost per lead spike and spend with no leads.
  if (cur.accounts.length > 1) {
    for (const a of cur.accounts) {
      const p = prev.accounts.find((x) => x.masked === a.masked);
      if (p) judge(`${a.label} (page)`, { spend: a.meta.spend, submissions: null, leads: a.meta.leads }, { spend: p.meta.spend, submissions: null, leads: p.meta.leads });
    }
  }

  // Account not spending: an account with an active campaign and no spend over the last notSpendingDays days (ending yesterday).
  const db = getDb();
  const nsStart = nyDayKey(addDays(yesterday, -(cfg.alerts.notSpendingDays - 1)));
  const nsEnd = nyDayKey(yesterday);
  for (const a of metaAccountsList()) {
    const active = (db.prepare(`SELECT COUNT(*) AS c FROM meta_campaigns WHERE account_id = ? AND effective_status = 'ACTIVE'`).get(a.id) as { c: number }).c;
    if (active === 0) continue;
    const spend = (db.prepare(`SELECT COALESCE(SUM(spend), 0) AS s FROM meta_insights WHERE level = 'account' AND object_id = ? AND day >= ? AND day <= ?`).get(a.id, nsStart, nsEnd) as { s: number }).s;
    if (spend === 0) alerts.push({ level: "warn", label: "Account not spending", text: `${accountDisplay(a.id, a.name, cfg)} (${maskAccountId(a.id)}) has ${n(active)} active campaign${active === 1 ? "" : "s"} but no spend from ${nsStart} to ${nsEnd}.` });
  }

  // Unmapped campaigns with spend or leads in the window.
  if (cur.unmapped.length > 0) {
    alerts.push({ level: "info", label: "Unmapped campaigns", text: `${n(cur.unmapped.length)} Meta campaign${cur.unmapped.length === 1 ? "" : "s"} with spend in the last ${n(d)} days match${cur.unmapped.length === 1 ? "es" : ""} no name pattern in config/marketing.json, sit${cur.unmapped.length === 1 ? "s" : ""} in an ad account with no default campaign, and ${cur.unmapped.length === 1 ? "is" : "are"} left out of every cost figure: ${cur.unmapped.slice(0, 5).map((u) => `${u.name} (${usd(u.spend)})`).join(", ")}${cur.unmapped.length > 5 ? ", …" : ""}.` });
  }
  void describeMetaEnv;
  return alerts;
}
