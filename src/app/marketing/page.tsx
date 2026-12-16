// Marketing (Meta ads) — owner request 2026-12-14; docs/DECISIONS.md #104.
// Reads the local cache only: the Meta tables filled every 15 minutes by the
// read-only Meta sync (src/lib/meta/sync.ts) and the same GHL tables the
// scorecard uses. Admins only by default (config/pages.json).
//
// Bands, same design system as the scorecard: Alerts · Overview tiles ·
// Army vs Veteran by account (split cards, active ads, enrollments by ad, the
// PDF exports) · NGT · Funnel by campaign · Trend · Campaign / ad set / ad
// tables · Lead quality. Decision #108 added the split, NGT and export parts.

import { fmtDateTime, fmtRange, isRangeKey, resolveRange, type RangeKey } from "@/lib/dates";
import { chartSeries } from "@/lib/design";
import { getState, latestSyncRuns } from "@/lib/db";
import { requirePage } from "@/lib/guard";
import { computeMarketingAlerts } from "@/lib/marketing/alerts";
import { computeMarketing, n, usd, NO_GROUP } from "@/lib/marketing/data";
import { marketingConfig } from "@/lib/marketing/config";
import { describeMetaEnv } from "@/lib/meta/env";
import { META_SYNC_KIND } from "@/lib/meta/sync";
import { coverage } from "@/lib/metrics";
import { explainSyncSummary } from "@/lib/syncStatus";
import { CORE_SYNC_KIND } from "@/lib/sync/core";
import BandHeading from "../BandHeading";
import LineChart from "../charts/LineChart";
import HBarChart from "../charts/HBarChart";
import ControlBar from "../ControlBar";
import KpiShell from "../KpiShell";
import Motion from "../Motion";
import RangePicker from "../RangePicker";
import Reveal from "../Reveal";
import type { Section } from "../sections";
import ActiveAdsTable from "./ActiveAdsTable";
import ByAdTable from "./ByAdTable";
import EnrollmentsTable from "./EnrollmentsTable";
import ExportBar from "./ExportBar";
import NgtCard from "./NgtCard";
import SplitCards from "./SplitCards";
import { businessConfig } from "@/lib/marketing/business";
import { activeAds, enrollmentsByAd, ngtData, splitCards } from "@/lib/marketing/outcomes";
import FunnelTable from "./FunnelTable";
import { byAdData, DUP_DAYS, DUP_WINDOW_MINUTES, recentDuplicates } from "@/lib/marketing/byAd";
import { isOnMeta } from "@/lib/marketing/config";
import MarketingTables from "./MarketingTables";
import MarketingTiles from "./MarketingTiles";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

const MKT_SECTIONS: Record<string, Section> = {
  overview: { id: "mkt-overview", name: "Overview", desc: "Spend, leads, cost per step, ROAS and true cost", icon: "marketing" },
  split: { id: "mkt-split", name: "Army vs Veteran by account", desc: "Spend split by lead outcome share · active ads · enrollments by ad · PDF exports", icon: "won" },
  ngt: { id: "mkt-ngt-band", name: "NGT · funder", desc: "Spend funded since the funder's first day and the Veteran share", icon: "invoices" },
  funnel: { id: "mkt-funnel", name: "Funnel by campaign", desc: "Spend → leads → appointments → submissions → enrollments", icon: "leads" },
  trend: { id: "mkt-trend", name: "Trend", desc: "Spend against submissions, week by week", icon: "activity" },
  tables: { id: "mkt-tables", name: "Campaigns, ad sets and ads", desc: "Delivery, cost and results by level", icon: "submissions" },
  quality: { id: "mkt-quality", name: "Lead quality by campaign", desc: "How far the leads from each campaign got", icon: "won" },
};

export default async function MarketingPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  await requirePage("marketing", "/marketing");
  const rangeParam = first(sp.range);
  const key: RangeKey = isRangeKey(rangeParam) ? rangeParam : "this_month";
  const from = first(sp.from);
  const to = first(sp.to);
  const now = new Date();
  const range = resolveRange(key, now, { from, to });
  const rangeQuery = new URLSearchParams({ range: key, ...(key === "custom" && from ? { from } : {}), ...(key === "custom" && to ? { to } : {}) }).toString();
  const cfg = marketingConfig();
  const env = describeMetaEnv();
  const cov = coverage();
  const lastCore = latestSyncRuns(CORE_SYNC_KIND, 1)[0];
  const lastMeta = latestSyncRuns(META_SYNC_KIND, 1)[0];
  const alerts = computeMarketingAlerts(now, cfg);
  const d = computeMarketing(range, now, alerts);
  const byAd = byAdData(range, cfg);
  const dups = recentDuplicates(now);
  const biz = businessConfig();
  const cards = splitCards(range, cfg, biz);
  const act = activeAds(range, now, cfg, biz);
  const enr = enrollmentsByAd(range, cfg, biz);
  const ngt = ngtData(now, cfg, biz);
  const hasMeta = Boolean(d.metaAsOf);
  const prevLabel = range.partial ? "same elapsed portion of the prior period" : "prior period";

  // Trend: spend (left axis) and submissions (right axis) by week, the configured number of weeks ending with the range's last week.
  const trendSeries = [
    { label: "Meta spend", color: chartSeries[0], points: d.trend.map((w) => ({ label: w.label, value: Math.round(w.spend) })), axis: "left" as const, format: "usd" as const },
    { label: "Submissions (GHL)", color: chartSeries[1], points: d.trend.map((w) => ({ label: w.label, value: w.submissions })), axis: "right" as const, format: "count" as const },
  ];
  const lastWeek = d.trend[d.trend.length - 1];
  const prevWeek = d.trend[d.trend.length - 2];

  // Lead quality: % of each campaign's leads (created in the range) that reached a tier, booked, submitted, or hit a dead end.
  const quality = d.quality.filter((q) => q.leads > 0 || q.key !== NO_GROUP);
  const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);
  const pctText = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
  const qualityBars = (field: "tier" | "booked" | "submitted" | "deadEnd", color: string) =>
    quality
      .filter((q) => q.leads > 0)
      .map((q) => ({ label: q.key === NO_GROUP ? "No campaign" : q.label, value: pct(q[field], q.leads) ?? 0, color, text: pctText(q[field], q.leads), detail: `${n(q[field])} of ${n(q.leads)} leads` }));

  return (
    <>
      <Reveal />
      <Motion />
      <ControlBar>
        <div className="control-sync">
          <span>
            <b>Last successful sync:</b> {cov.lastCoreSyncOkAt ? fmtDateTime(cov.lastCoreSyncOkAt) : "never"} (GHL) · {d.metaAsOf ? fmtDateTime(d.metaAsOf) : "never"} (Meta)
          </span>
          {lastCore && lastCore.ok === 0 ? (
            <span>
              <span className="pill pill-warn">last GHL attempt partial</span> <span title={lastCore.summary ?? undefined}>{explainSyncSummary(lastCore.summary)}</span>
            </span>
          ) : null}
          {lastMeta && lastMeta.ok === 0 ? (
            <span>
              <span className="pill pill-warn">last Meta attempt partial</span> <span title={lastMeta.summary ?? undefined}>Details under Settings › Mapping.</span>
            </span>
          ) : null}
          {!d.backfillDone && hasMeta ? (
            <span>
              <span className="pill pill-info">Meta history still loading</span> <span>from {d.metaFrom ?? "—"} so far; older ranges fill in over the next syncs.</span>
            </span>
          ) : null}
          <span>
            <b>Date range:</b> {range.label}, {fmtRange(range.start, range.end, range.partial)}
          </span>
          <span>
            <b>Compared with:</b> {fmtRange(range.prevStart, range.prevEnd, range.partial)}
            {range.partial ? " (same elapsed portion)" : ""}
          </span>
        </div>
        <RangePicker active={key} from={from} to={to} basePath="/marketing" />
      </ControlBar>

      {!env.configured ? (
        <div className="band-inner">
          <div className="callout callout-warn">
            <b>Meta is not connected on this server.</b> Set META_ACCESS_TOKEN and META_AD_ACCOUNT_IDS in the host&apos;s environment variables (never in the code) and restart; the first sync then loads the last {cfg.sync.backfillMonths} months of
            spend over a few runs. GHL figures below are live; every cost figure is unavailable until then.
          </div>
        </div>
      ) : !hasMeta ? (
        <div className="band-inner">
          <div className="callout callout-info">
            <b>No Meta sync has completed yet.</b> The first run starts a few seconds after the server boots and after each GHL sync; you can also start one under Settings › Mapping. Spend and Meta leads show as zero until then.
          </div>
        </div>
      ) : null}

      <section className="band band-dark" id="mkt-alerts">
        <div className="band-inner">
          <h1 className="page-title">Marketing · Meta ads</h1>
          <div className="mkt-alerts" data-mkt-alerts={alerts.length}>
            {alerts.length === 0 ? (
              <div className="callout callout-info">
                <b>No alerts.</b> Spend and submissions moved together over the last {cfg.alerts.compareDays} days, cost per lead held, every account with an active campaign is spending, and every Meta campaign with spend is mapped.
              </div>
            ) : (
              alerts.map((a, i) => (
                <div key={i} className={`callout ${a.level === "bad" ? "callout-bad" : a.level === "warn" ? "callout-warn" : "callout-info"}`}>
                  <b>{a.label}.</b> {a.text}
                </div>
              ))
            )}
          </div>
          <p className="note">
            Alerts compare the last {cfg.alerts.compareDays} days (ending yesterday, so Meta&apos;s late attribution has mostly landed) with the {cfg.alerts.compareDays} days before, whatever range is selected; thresholds are in config/marketing.json. The same alerts go
            out in the Sunday report&apos;s Marketing section.
          </p>
        </div>
      </section>

      <section className="band band-light" id={MKT_SECTIONS.overview.id}>
        <div className="band-inner">
          <BandHeading s={MKT_SECTIONS.overview} />
          <MarketingTiles tiles={d.tiles} rangeQuery={rangeQuery} rangeLabel={range.label} />
          <p className="note">
            Mapped campaigns only ({cfg.campaigns.filter((g) => isOnMeta(g, cfg)).map((g) => g.label).join(", ") || "none"}); change is against the {prevLabel}. {d.notes[0]}
          </p>
        </div>
      </section>

      <section className="band band-dark" id={MKT_SECTIONS.split.id}>
        <div className="band-inner">
          <BandHeading s={MKT_SECTIONS.split} />
          <ExportBar rangeKey={key} from={from} to={to} months={ngt.months} funderName={ngt.name} />
          <SplitCards data={cards} />
          <div className="stat kpi reveal mkt-tables-card" data-kpi="mkt-active">
            <div className="kpi-head">
              <div className="kpi-head-row">
                <div className="label">Active ads</div>
              </div>
              <div className="kpi-sub note">Only ads Meta reports as ACTIVE · status, budget, days running, spend and what the ads produced in GHL · cheapest submission first; the three best badged, spend without a submission flagged</div>
            </div>
            <ActiveAdsTable data={act} rangeLabel={range.label} />
          </div>
          <div className="stat kpi reveal mkt-tables-card" data-kpi="mkt-enroll">
            <div className="kpi-head">
              <div className="kpi-head-row">
                <div className="label">Enrollments by ad</div>
              </div>
              <div className="kpi-sub note">Every ad that produced at least one won in the range · won count, cost per won, revenue (won × enrollment value) and ROAS</div>
            </div>
            <EnrollmentsTable data={enr} rangeLabel={range.label} value={cards.value} />
          </div>
        </div>
      </section>

      <section className="band band-light" id={MKT_SECTIONS.ngt.id}>
        <div className="band-inner">
          <BandHeading s={MKT_SECTIONS.ngt} />
          <NgtCard ngt={ngt} />
        </div>
      </section>

      <section className="band band-dark" id={MKT_SECTIONS.funnel.id}>
        <div className="band-inner">
          <BandHeading s={MKT_SECTIONS.funnel} />
          <KpiShell
            id="mkt-funnel-card"
            className="kpi-title-xl kpi-chart-auto"
            title="Funnel by campaign"
            subtitle={`Spend → leads → appointments → submissions → enrollments, with the cost at each step · ${range.label}`}
            value={
              <div className="stat-pair">
                <div>
                  <div className="stat-value" data-mkt-funnel-spend={d.mappedTotal.meta.spend.toFixed(2)}>
                    {usd(d.mappedTotal.meta.spend)}
                  </div>
                  <div className="note">Spend (mapped)</div>
                </div>
                <div>
                  <div className="stat-value" data-mkt-funnel-subs={d.mappedTotal.ghl.submissions}>
                    {n(d.mappedTotal.ghl.submissions)}
                  </div>
                  <div className="note">Submissions (mapped)</div>
                </div>
                <div>
                  <div className="stat-value" data-mkt-funnel-won={d.mappedTotal.ghl.enrollments}>
                    {n(d.mappedTotal.ghl.enrollments)}
                  </div>
                  <div className="note">Enrollments (mapped)</div>
                </div>
              </div>
            }
            pill={<span className="pill pill-neutral">{n(d.unmapped.length)} unmapped</span>}
            goalLine={
              <span>
                All GHL contacts in range: <b>{n(d.allTotal.leads)}</b> leads · <b>{n(d.allTotal.appointments)}</b> appointments · <b>{n(d.allTotal.submissions)}</b> submissions · <b>{n(d.allTotal.enrollments)}</b> enrollments (the campaign rows plus No campaign add up to these)
              </span>
            }
            deltaLine={<span className="kpi-muted">Meta account total for the range: {usd(d.accountSpend)} across every campaign, mapped or not.</span>}
            body={<FunnelTable groups={d.groups} mapped={d.mappedTotal} accounts={d.accountRows} unmapped={d.unmapped} rangeQuery={rangeQuery} rangeLabel={range.label} />}
            notes={[d.notes[0], d.notes[1], d.commissionNote]}
          />

          <KpiShell
            id="mkt-byad-card"
            className="kpi-title-xl kpi-chart-auto"
            title="By ad"
            subtitle={`Leads, submissions and wons by the Meta ad the contact came from (its AD ID, then Adset ID, then Campaign ID; the tag or source when it has none) · ${range.label}`}
            value={
              <div className="stat-pair">
                <div>
                  <div className="stat-value" data-mkt-byad-with-ad={byAd.coverage.withAdId}>
                    {byAd.coverage.contacts > 0 ? `${Math.round((byAd.coverage.withAdId / byAd.coverage.contacts) * 100)}%` : "—"}
                  </div>
                  <div className="note">of {n(byAd.coverage.contacts)} leads carry an AD ID</div>
                </div>
                <div>
                  <div className="stat-value">{n(byAd.coverage.adsetOnly + byAd.coverage.campaignOnly)}</div>
                  <div className="note">ad set or campaign id only</div>
                </div>
                <div>
                  <div className="stat-value">{n(byAd.coverage.none)}</div>
                  <div className="note">no Meta id (tag / source only)</div>
                </div>
              </div>
            }
            pill={<span className="pill pill-neutral">{n(byAd.views.ad.length)} rows</span>}
            goalLine={
              <span>
                Every row adds up to the funnel: <b>{n(byAd.totals.leads)}</b> leads · <b>{n(byAd.totals.submissions)}</b> submissions · <b>{n(byAd.totals.won)}</b> won, whichever grouping is shown.
              </span>
            }
            deltaLine={<span className="kpi-muted">GHL&apos;s Facebook lead integration fills the three ids on new leads; older leads may carry only a Campaign ID or none, and then fall back to their tag or source.</span>}
            body={<ByAdTable views={byAd.views} rangeLabel={range.label} />}
            notes={[
              "Spend and Meta leads are the Meta object's own figures for the range at the grouping shown; a row that is not a Meta object at that level (a contact known only to its ad set or campaign, an id Meta never sent, or the tag / source fallback) shows — rather than $0, and its spend sits under the ads above it. Cost / sub = spend ÷ submissions. Won is a count of opportunities that became won in the range, never a value.",
              "Page: the Facebook page named in the contact's GHL source (\"Facebook form lead (<page>)\") when the source carries one, else the page label of the ad account in config/marketing.json, marked · account.",
            ]}
          />

          <div className="stat kpi reveal mkt-dups-card" data-kpi="mkt-dups" data-mkt-dups={dups.length}>
            <div className="kpi-head">
              <div>
                <div className="kpi-title">Possible duplicates (last {DUP_DAYS} days)</div>
                <div className="note">
                  Contacts created in the last {DUP_DAYS} days that share an email or phone with another contact created within {DUP_WINDOW_MINUTES} minutes of them — the sign that two integrations (Zapier and GHL&apos;s native Facebook lead integration) both created the lead. Read-only: nothing is
                  merged or changed in GHL.
                </div>
              </div>
              <span className={`pill ${dups.length === 0 ? "pill-ok" : "pill-warn"}`}>{n(dups.length)} pair{dups.length === 1 ? "" : "s"}</span>
            </div>
            {dups.length === 0 ? (
              <p className="note">No two contacts created within {DUP_WINDOW_MINUTES} minutes of each other share an email or phone in the last {DUP_DAYS} days.</p>
            ) : (
              <div className="scroll">
                <table className="rep-table mkt-dups">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email / phone</th>
                      <th>First created</th>
                      <th>Source</th>
                      <th>Second created</th>
                      <th>Source</th>
                      <th className="num">Minutes apart</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dups.slice(0, 100).map((p) => (
                      <tr key={`${p.a.id}|${p.b.id}`}>
                        <td className="rep-name">
                          <b>{p.a.name ?? "—"}</b>
                          {p.b.name && p.b.name !== p.a.name ? <span className="note"> · {p.b.name}</span> : null}
                        </td>
                        <td className="note">
                          {p.match !== "phone" ? (p.a.email ?? p.b.email ?? "—") : null}
                          {p.match === "both" ? " · " : null}
                          {p.match !== "email" ? (p.a.phone ?? p.b.phone ?? "—") : null}
                          <span className="note"> ({p.match === "both" ? "email and phone" : p.match})</span>
                        </td>
                        <td className="note">{p.a.dateAdded ? fmtDateTime(new Date(p.a.dateAdded)) : "—"}</td>
                        <td className="note">{p.a.source ?? "—"}</td>
                        <td className="note">{p.b.dateAdded ? fmtDateTime(new Date(p.b.dateAdded)) : "—"}</td>
                        <td className="note">{p.b.source ?? "—"}</td>
                        <td className="num">{p.minutesApart}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {dups.length > 100 ? <p className="note">First 100 of {n(dups.length)} pairs, newest first.</p> : null}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="band band-light" id={MKT_SECTIONS.trend.id}>
        <div className="band-inner">
          <BandHeading s={MKT_SECTIONS.trend} />
          <KpiShell
            id="mkt-trend"
            className="kpi-title-xl"
            title="Spend vs submissions by week"
            subtitle={`Meta spend (all campaigns) and GHL submissions (every contact), Monday-to-Sunday weeks · last ${cfg.trend.weeks} weeks ending with the range`}
            value={
              <div className="stat-pair">
                <div>
                  <div className="stat-value">{lastWeek ? usd(lastWeek.spend) : "—"}</div>
                  <div className="note">Spend, {lastWeek?.partial ? "this week so far" : "last week shown"}</div>
                </div>
                <div>
                  <div className="stat-value">{lastWeek ? n(lastWeek.submissions) : "—"}</div>
                  <div className="note">Submissions, same week</div>
                </div>
              </div>
            }
            pill={<span className="pill pill-neutral">weekly</span>}
            goalLine={
              lastWeek && prevWeek ? (
                <span>
                  Week before: <b>{usd(prevWeek.spend)}</b> spend · <b>{n(prevWeek.submissions)}</b> submissions{lastWeek.partial ? " (full week)" : ""}
                </span>
              ) : (
                <span className="kpi-muted"> </span>
              )
            }
            deltaLine={<span className="kpi-muted">Spend on the left axis, submissions on the right; hover a week for both figures.</span>}
            chart={<LineChart series={trendSeries} height={260} leftLabel="Spend" rightLabel="Submissions" />}
            breakdown={d.trend.map((w) => ({ label: `${w.label}${w.partial ? " (in progress)" : ""}`, value: `${usd(w.spend)} · ${n(w.metaLeads)} Meta leads · ${n(w.ghlLeads)} GHL leads · ${n(w.submissions)} submissions` }))}
            notes={["Weeks are Monday to Sunday, America/New_York; spend is every Meta campaign's daily insights over the week's days (the account's timezone), submissions are the submission ledger for the week, whatever campaign. A week in progress shows the days so far."]}
          />
        </div>
      </section>

      <section className="band band-dark" id={MKT_SECTIONS.tables.id}>
        <div className="band-inner">
          <BandHeading s={MKT_SECTIONS.tables} />
          <div className="stat kpi reveal mkt-tables-card" data-kpi="mkt-tables">
            <MarketingTables tables={d.tables} rangeLabel={range.label} />
          </div>
        </div>
      </section>

      <section className="band band-light" id={MKT_SECTIONS.quality.id}>
        <div className="band-inner">
          <BandHeading s={MKT_SECTIONS.quality} />
          <KpiShell
            id="mkt-quality"
            className="kpi-title-xl kpi-chart-auto"
            title="Lead quality by campaign"
            subtitle={`Leads created in the range, judged as of the last sync · ${range.label}`}
            value={
              <div className="stat-pair">
                <div>
                  <div className="stat-value">{n(quality.reduce((s, q) => s + q.leads, 0))}</div>
                  <div className="note">Leads created</div>
                </div>
                <div>
                  <div className="stat-value">{pctText(quality.reduce((s, q) => s + q.booked, 0), quality.reduce((s, q) => s + q.leads, 0))}</div>
                  <div className="note">Booked an appointment</div>
                </div>
              </div>
            }
            pill={<span className="pill pill-neutral">as of last sync</span>}
            goalLine={<span className="kpi-muted">Tier = tagged "tier N" or in a Tier stage · Booked = any appointment · Dead-end = lost, DND, unqualified, or in a dead-end stage</span>}
            deltaLine={<span className="kpi-muted">Same leads as the Leads band of the Dashboard, split by campaign tag or source.</span>}
            chart={
              <div className="mkt-quality-charts">
                <div>
                  <div className="label kpi-notes-title">Reached a tier</div>
                  <HBarChart rows={qualityBars("tier", chartSeries[0])} height={Math.max(90, 28 * qualityBars("tier", "").length + 16)} maxValue={100} emptyText="No leads in range." />
                </div>
                <div>
                  <div className="label kpi-notes-title">Booked</div>
                  <HBarChart rows={qualityBars("booked", chartSeries[1])} height={Math.max(90, 28 * qualityBars("booked", "").length + 16)} maxValue={100} emptyText="No leads in range." />
                </div>
                <div>
                  <div className="label kpi-notes-title">Dead-end</div>
                  <HBarChart rows={qualityBars("deadEnd", chartSeries[4])} height={Math.max(90, 28 * qualityBars("deadEnd", "").length + 16)} maxValue={100} emptyText="No leads in range." />
                </div>
              </div>
            }
            body={
              <div className="scroll">
                <table className="rep-table mkt-quality">
                  <thead>
                    <tr>
                      <th>Campaign</th>
                      <th className="num">Leads</th>
                      <th className="num">Reached a tier</th>
                      <th className="num">Booked</th>
                      <th className="num">Submitted</th>
                      <th className="num">Dead-end</th>
                      <th className="num">No history</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quality.map((q) => (
                      <tr key={q.key} data-mkt-quality={q.key} data-mkt-q-leads={q.leads}>
                        <td className="rep-name">
                          <b>{q.label}</b>
                        </td>
                        <td className="num">{n(q.leads)}</td>
                        <td className="num">
                          {pctText(q.tier, q.leads)} <span className="note">({n(q.tier)})</span>
                        </td>
                        <td className="num">
                          {pctText(q.booked, q.leads)} <span className="note">({n(q.booked)})</span>
                        </td>
                        <td className="num">
                          {pctText(q.submitted, q.leads)} <span className="note">({n(q.submitted)})</span>
                        </td>
                        <td className="num">
                          {pctText(q.deadEnd, q.leads)} <span className="note">({n(q.deadEnd)})</span>
                        </td>
                        <td className="num note">{n(q.historyUnavailable)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            }
            notes={[
              "Reached a tier — the contact carries a \"tier N\" tag or its opportunity sits in a Tier stage. Booked — at least one appointment exists for the contact. Submitted — a CA 101 or IAU App submission. Dead-end — the opportunity is lost, the contact is tagged dnd or unqualified, or the opportunity sits in a dead-end stage (config/leads.json). No history — leads created before milestone tracking began, whose stage history is unknown.",
              d.notes[0],
            ]}
          />
          <p className="note">{d.notes[2]} Last Meta sync {lastMeta ? fmtDateTime(lastMeta.started_at) : "never"}; Meta sync state {getState("meta:last_summary") ? "recorded" : "none"} under Settings › Mapping.</p>
        </div>
      </section>
    </>
  );
}
