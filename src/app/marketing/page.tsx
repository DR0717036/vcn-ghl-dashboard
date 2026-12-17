// Marketing (Meta ads) — owner request 2026-12-14; docs/DECISIONS.md #104.
// Reads the local cache only: the Meta tables filled every 15 minutes by the
// read-only Meta sync (src/lib/meta/sync.ts) and the same GHL tables the
// scorecard uses. Admins only by default (config/pages.json).
//
// Bands, same design system as the scorecard: Alerts · Overview tiles ·
// Army vs Veteran by account (split cards, active ads, enrollments by ad,
// unknown-type wons, the PDF exports) · NGT · Per-ad detail (funnel per ad,
// rep by ad, cohort, fatigue) · Funnel by campaign (+ By ad, duplicates) ·
// Trend · Campaign / ad set / ad tables · Lead quality. Decision #108 added
// the split, NGT and export parts; decision #110 the pipeline-first lead
// type, match rate, targets, confidence, cohort, fatigue and the unified ad
// table (one computation, src/lib/marketing/outcomes.ts adTable, feeds every
// per-ad table, so they agree by construction).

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
import AdTable from "./AdTable";
import ExportBar from "./ExportBar";
import NgtCard from "./NgtCard";
import RepAdTable from "./RepAdTable";
import SplitCards from "./SplitCards";
import { businessConfig } from "@/lib/marketing/business";
import { LEAD_TYPE_RULE_TEXT } from "@/lib/marketing/leadType";
import { adTable, cohortByAd, fatigueByAd, hierarchy, ngtData, repByAd, splitCards, thresholdText } from "@/lib/marketing/outcomes";
import FunnelTable from "./FunnelTable";
import { DUP_DAYS, DUP_WINDOW_MINUTES, recentDuplicates } from "@/lib/marketing/byAd";
import { isOnMeta } from "@/lib/marketing/config";
import MarketingTables from "./MarketingTables";
import MarketingTiles from "./MarketingTiles";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

const MKT_SECTIONS: Record<string, Section> = {
  overview: { id: "mkt-overview", name: "Overview", desc: "Spend, leads, cost per step and true cost", icon: "marketing" },
  split: { id: "mkt-split", name: "Army vs Veteran by account", desc: "Spend split by lead outcome share · active ads · enrollments by ad · PDF exports", icon: "won" },
  ngt: { id: "mkt-ngt-band", name: "NGT · funder", desc: "Spend funded since the funder's first day, the Veteran share and NGT's return", icon: "invoices" },
  perad: { id: "mkt-perad", name: "Per-ad detail", desc: "Funnel per ad · rep by ad · cohort to date · fatigue", icon: "activity" },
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
  const dups = recentDuplicates(now);
  const biz = businessConfig();
  const h = hierarchy();
  const cards = splitCards(range, cfg, biz, h);
  const table = adTable(range, now, cfg, biz, h);
  const cohort = cohortByAd(range, now, table, cfg, biz, h);
  const fatigue = fatigueByAd(range, now, table, cfg, biz, h);
  const repad = repByAd(range, now, table, h);
  const ngt = ngtData(now, cfg, biz, h);
  const hasMeta = Boolean(d.metaAsOf);
  const prevLabel = range.partial ? "same elapsed portion of the prior period" : "prior period";
  const th = table.thresholds;
  const targetsSet = th.targets.cps !== null || th.targets.cpwVeteran !== null || th.targets.cpwArmy !== null;
  const flaggedCount = table.active.filter((r) => r.flagged).length;
  const gapCount = table.rows.filter((r) => r.trackingGap).length;
  const lowCount = table.rows.filter((r) => r.confidence === "low").length;
  const enrollTotalWon = table.enrollments.reduce((s, r) => s + r.won, 0);
  const attributionNote = table.attributionNote;
  const confidenceNote = `Confidence: "low" under ${n(table.confidenceRule.minSubmissions)} submissions or under ${n(table.confidenceRule.minWon)} won over the trailing ${n(table.trailingDays)}-day window (${table.trailingText}), not the range; treat low-confidence costs as weak evidence. Cost / won (trailing) = the object's spend ÷ its wons over that window and is the headline cost per won; Cost / won (range) counts the wons landed in the range.`;
  const matchNote = `Meta leads = Meta's own lead count for the ad; GHL leads = contacts carrying its AD ID; match = GHL ÷ Meta. Under ${Math.round(table.trackingGapBelow * 100)}% the row carries a "tracking gap" badge and no flagged / best verdict: its leads are not reaching GHL with their ids, so its outcome figures understate reality.`;
  const idOnly = "Ad-id attributed leads only: these rows count the contacts carrying an AD ID (the account cards above also include leads placed on an account by source, form name or tag, so they carry more leads than the tables).";
  const smallNote = `Rows under ${usd(table.smallTestSpend)} of their own spend collapse into one "small tests" row (expandable). Where several ads share a name, the shortest tail of the ad id that tells them apart follows the name. Budgets belong to the ad set, or to the campaign when it holds the budget (CBO): an ad row shows its owner's budget marked "ad set" or "campaign", and the ad set / campaign groupings show it on the owning row.`;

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
          <div className="callout callout-info mkt-thresholds" data-mkt-thresholds={targetsSet ? "target" : "provisional"} data-mkt-th-cps={th.cps.value === null ? "" : th.cps.value.toFixed(2)} data-mkt-th-cpw-vet={th.cpwVeteran.value === null ? "" : th.cpwVeteran.value.toFixed(2)} data-mkt-th-cpw-army={th.cpwArmy.value === null ? "" : th.cpwArmy.value.toFixed(2)}>
            <b>Thresholds in force{targetsSet ? "" : " (provisional)"}, one set for every ad account.</b> Cost per submission <b>{thresholdText(th.cps)}</b> · cost per won, Veteran <b>{thresholdText(th.cpwVeteran)}</b> · cost per won, Army <b>{thresholdText(th.cpwArmy)}</b>.{" "}
            {targetsSet ? "Set" : `No target set yet, so every threshold is provisional: the median of every account's per-ad cost over the trailing ${n(th.trailingDays)} days (${th.windowText}) × ${th.factor}, and a cost-per-won threshold is capped at the revenue per won minus the ${usd(biz.economics.repCommissionPerWon)} rep commission (${usd(th.caps.veteran)} Veteran, ${usd(th.caps.army)} Army). Set targets`}{" "}
            under <a href="/settings?tab=targets">Settings › Marketing targets</a>; the Ask AI page&apos;s CMO can propose them. The flag below uses the cost-per-submission threshold; the &quot;best&quot; badges rank active ads by trailing cost per won against the cost-per-won threshold for the ad&apos;s majority lead type.
          </div>
          <SplitCards data={cards} typeRule={LEAD_TYPE_RULE_TEXT} funderName={ngt.name} />
          <div className="stat kpi reveal mkt-tables-card mkt-adtable" data-kpi="mkt-active">
            <div className="kpi-head">
              <div className="kpi-head-row">
                <div className="label">Active ads</div>
                <span className={`pill ${flaggedCount ? "pill-warn" : "pill-ok"}`}>{n(flaggedCount)} flagged</span>
              </div>
              <div className="kpi-sub note">
                Only ads Meta reports as ACTIVE · ad-id attributed leads only · the same columns as By ad and Enrollments by ad, cheapest trailing cost per won first · the three best (cheapest trailing cost per won at or under the cost-per-won threshold for the ad&apos;s majority lead type) badged, spend past {biz.thresholds.flagSpendMultiple}× the cost-per-submission threshold with no submission flagged · tracking-gap rows carry no verdict
              </div>
            </div>
            <AdTable
              preset="active"
              rows={table.active}
              rangeLabel={range.label}
              hookPrefix="active"
              hooks={{ "data-mkt-active-flagged": flaggedCount }}
              smallTestSpend={table.smallTestSpend}
              emptyText="No ad is ACTIVE on Meta right now (or no Meta sync has completed)."
              notes={[idOnly, attributionNote, matchNote, confidenceNote, smallNote, "Won is a count of opportunities that became won in the range; revenue = won × the enrollment value for the lead type in config/marketing-business.json, never the value GHL carries on the opportunity."]}
            />
          </div>
          <div className="stat kpi reveal mkt-tables-card mkt-adtable" data-kpi="mkt-enroll">
            <div className="kpi-head">
              <div className="kpi-head-row">
                <div className="label">Enrollments by ad</div>
                <span className="pill pill-neutral">{n(enrollTotalWon)} of {n(table.wonElsewhere.total)} won</span>
              </div>
              <div className="kpi-sub note">Every ad that produced at least one won in the range · ad-id attributed only · won by type, cost per won, revenue (won × enrollment value) and ROAS · most wons first</div>
            </div>
            <AdTable
              preset="enrollments"
              rows={table.enrollments}
              rangeLabel={range.label}
              hookPrefix="enroll"
              hooks={{ "data-mkt-enroll-total-won": table.wonElsewhere.total, "data-mkt-enroll-rows-won": enrollTotalWon }}
              smallTestSpend={table.smallTestSpend}
              emptyText="No ad produced a won in the range."
              notes={[
                `${n(table.wonElsewhere.total)} won in the range in all: ${n(enrollTotalWon)} from these ads, ${n(table.wonElsewhere.coarse)} from contacts known only to an ad set or campaign, ${n(table.wonElsewhere.placed)} on leads placed on an account by source, form or tag (on the cards, not here), ${n(table.wonElsewhere.unplaced)} unplaced. A won on a contact of unknown type counts as a won but earns no revenue here; the list below names them.`,
                idOnly,
                attributionNote,
                confidenceNote,
              ]}
            />
          </div>
          <div className="stat kpi reveal mkt-unknown-wons" data-kpi="mkt-unknown-wons" data-mkt-unknown-wons={table.unknownWons.length}>
            <div className="kpi-head">
              <div>
                <div className="kpi-title">Wons with unknown lead type</div>
                <div className="note">
                  Opportunities that became won in the range whose contact has no lead type: the won is in a pipeline outside Army CA and Veteran G.I. Bill, or the contact has no program opportunity and neither an army nor a veteran tag. They count as won but earn no revenue in the figures above. Fix them in GHL (move the opportunity to the program pipeline, or tag the contact); this page only lists them.
                </div>
              </div>
              <span className={`pill ${table.unknownWons.length === 0 ? "pill-ok" : "pill-warn"}`}>{n(table.unknownWons.length)}</span>
            </div>
            {table.unknownWons.length === 0 ? (
              <p className="note">Every won in the range has a lead type. {LEAD_TYPE_RULE_TEXT}</p>
            ) : (
              <div className="scroll">
                <table className="rep-table">
                  <thead>
                    <tr>
                      <th>Contact</th>
                      <th>Won at</th>
                      <th>Pipeline</th>
                      <th>Tags</th>
                      <th>Ad</th>
                      <th>Owner</th>
                    </tr>
                  </thead>
                  <tbody>
                    {table.unknownWons.map((w) => (
                      <tr key={`${w.contactId}|${w.wonAt}`}>
                        <td className="rep-name">
                          <b>{w.name ?? w.contactId}</b>
                        </td>
                        <td className="note">{fmtDateTime(new Date(w.wonAt))}</td>
                        <td className="note">{w.pipeline}</td>
                        <td className="note">{w.tags.length ? w.tags.join(", ") : "—"}</td>
                        <td className="note">{w.adName ?? "no Meta id"}</td>
                        <td className="note">{w.owner ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="band band-light" id={MKT_SECTIONS.ngt.id}>
        <div className="band-inner">
          <BandHeading s={MKT_SECTIONS.ngt} />
          <NgtCard ngt={ngt} typeRule={LEAD_TYPE_RULE_TEXT} />
        </div>
      </section>

      <section className="band band-dark" id={MKT_SECTIONS.perad.id}>
        <div className="band-inner">
          <BandHeading s={MKT_SECTIONS.perad} />
          <div className="stat kpi reveal mkt-tables-card mkt-adtable" data-kpi="mkt-perad">
            <div className="kpi-head">
              <div className="kpi-head-row">
                <div className="label">Funnel per ad</div>
                <span className="pill pill-neutral">{n(gapCount)} tracking gap{gapCount === 1 ? "" : "s"} · {n(lowCount)} low confidence</span>
              </div>
              <div className="kpi-sub note">Leads → appointments booked → held → submissions → won, with lead→appointment, lead→submission and lost rates per ad · ad-id attributed leads only · the same rows as By ad, most leads first</div>
            </div>
            <AdTable
              preset="funnel"
              rows={table.rows}
              rangeLabel={range.label}
              hookPrefix="perad"
              smallTestSpend={table.smallTestSpend}
              emptyText="No ad has spend or a lead in the range."
              notes={[
                "Appointments = appointments booked (not deleted, any status) for the ad's leads; held = those marked showed. Lost = leads whose live opportunity has status lost. Rates are of the ad's leads; a low lead→appointment rate with a normal match rate points at the leads, a normal lead→appointment rate with slow submissions points at follow-up (see Rep by ad).",
                attributionNote,
                matchNote,
              ]}
            />
          </div>
          <div className="stat kpi reveal mkt-tables-card" data-kpi="mkt-repad">
            <div className="kpi-head">
              <div className="kpi-head-row">
                <div className="label">Rep by ad</div>
              </div>
              <div className="kpi-sub note">Each rep&apos;s leads from each ad and what became of them, so bad leads can be told from slow follow-up · ad-id attributed leads only · pick a rep to filter</div>
            </div>
            <RepAdTable rows={repad.rows} reps={repad.reps} rangeLabel={range.label} />
            <p className="note">
              A lead is credited to the owner of its live program opportunity (latest updated), else to the contact&apos;s assigned user; a lead with neither sits under &quot;Unassigned&quot;. Rows add up to the ads&apos; leads. {attributionNote}
            </p>
          </div>
          <div className="stat kpi reveal mkt-tables-card mkt-adtable" data-kpi="mkt-cohort">
            <div className="kpi-head">
              <div className="kpi-head-row">
                <div className="label">Cohort: leads created in the range, followed to today</div>
                <span className={`pill ${cohort.maturing ? "pill-info" : "pill-neutral"}`}>{cohort.maturing ? "still maturing" : "mature"}</span>
              </div>
              <div className="kpi-sub note">
                Submissions and wons to date for the leads created in {range.label}, by ad and by type · ad-id attributed leads only · cost per submission / won on the range&apos;s spend · trailing {n(cohort.trailingDays)}-day cost per won · submissions per $1,000 for ads under {n(cohort.newAdDays)} days old
              </div>
            </div>
            <AdTable
              preset="cohort"
              rows={cohort.rows}
              rangeLabel={range.label}
              hookPrefix="cohort"
              hooks={{ "data-mkt-cohort-maturing": cohort.maturing ? 1 : 0, "data-mkt-cohort-subs-todate": cohort.totals.submissions, "data-mkt-cohort-won-todate": cohort.totals.won, "data-mkt-cohort-days-won-army": cohort.daysToWon.army ?? "", "data-mkt-cohort-days-won-vet": cohort.daysToWon.veteran ?? "" }}
              smallTestSpend={table.smallTestSpend}
              emptyText="No ad has a lead in the range."
              notes={[
                `A cohort is "still maturing" while its range ended under ${n(cohort.maturingDays)} days ago: its submissions and wons to date will still rise, so its costs are upper bounds. The range's own Submissions / Won columns count events inside the range; the cohort columns follow the same leads to today.`,
                `Trailing cost per won = the ad's spend over ${cohort.trailingText} ÷ its wons in that window, for a steadier read than one period. Submissions per $1,000 is shown for ads under ${n(cohort.newAdDays)} days old, where cost per won is not yet meaningful.`,
                `Median days from lead created to won, for this cohort's wons to date: Army ${cohort.daysToWon.army === null ? "—" : n(cohort.daysToWon.army)}${cohort.daysToWon.sample.army ? ` (${n(cohort.daysToWon.sample.army)} won)` : ""} · Veteran ${cohort.daysToWon.veteran === null ? "—" : n(cohort.daysToWon.veteran)}${cohort.daysToWon.sample.veteran ? ` (${n(cohort.daysToWon.sample.veteran)} won)` : ""} · all ${cohort.daysToWon.all === null ? "—" : n(cohort.daysToWon.all)}.`,
                attributionNote,
                confidenceNote,
              ]}
            />
          </div>
          <div className="stat kpi reveal mkt-tables-card mkt-adtable" data-kpi="mkt-fatigue">
            <div className="kpi-head">
              <div className="kpi-head-row">
                <div className="label">Fatigue: {fatigue.windowText} vs {fatigue.priorText}</div>
                <span className={`pill ${fatigue.rows.some((r) => r.fatigue) ? "pill-warn" : "pill-ok"}`}>{n(fatigue.rows.filter((r) => r.fatigue).length)} fatigued</span>
              </div>
              <div className="kpi-sub note">
                Frequency, CTR and CPM per ad from Meta&apos;s insights (read-only) over the last {n(fatigue.windowDays)} days of the range, ad-id attributed leads only, the CTR before, and cost per submission in each window · fatigue = frequency above {fatigue.rule.frequencyAbove} and CTR down more than {fatigue.rule.ctrDropPct}%
              </div>
            </div>
            <AdTable
              preset="fatigue"
              rows={fatigue.rows}
              rangeLabel={range.label}
              hookPrefix="fatigue"
              smallTestSpend={table.smallTestSpend}
              emptyText="No ad had spend in the window."
              notes={[
                "Frequency = impressions ÷ reach over the window (Meta's daily reach summed, so it is a floor on true frequency); CTR = link clicks ÷ impressions; CPM = spend per 1,000 impressions. Cost per submission in the window = the window's spend ÷ submissions by the window's leads.",
                attributionNote,
              ]}
            />
          </div>
        </div>
      </section>

      <section className="band band-light" id={MKT_SECTIONS.funnel.id}>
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
            className="kpi-title-xl kpi-chart-auto mkt-adtable"
            title="By ad"
            subtitle={`Leads, submissions and wons by the Meta ad the contact came from (its AD ID, then Adset ID, then Campaign ID; a contact with none sits in a tag / source row, never on an ad; match rate from ad ids only) · ${range.label}`}
            value={
              <div className="stat-pair">
                <div>
                  <div className="stat-value" data-mkt-byad-with-ad={table.coverage.withAdId}>
                    {table.coverage.contacts > 0 ? `${Math.round((table.coverage.withAdId / table.coverage.contacts) * 100)}%` : "—"}
                  </div>
                  <div className="note">of {n(table.coverage.contacts)} leads carry an AD ID</div>
                </div>
                <div>
                  <div className="stat-value">{n(table.coverage.adsetOnly + table.coverage.campaignOnly)}</div>
                  <div className="note">ad set or campaign id only</div>
                </div>
                <div>
                  <div className="stat-value">{n(table.coverage.none)}</div>
                  <div className="note">no Meta id (tag / source only)</div>
                </div>
              </div>
            }
            pill={<span className="pill pill-neutral">{n(table.views.ad.length)} rows</span>}
            goalLine={
              <span>
                Every row adds up to the funnel: <b>{n(table.totals.leads)}</b> leads · <b>{n(table.totals.submissions)}</b> submissions · <b>{n(table.totals.won)}</b> won, whichever grouping is shown.
              </span>
            }
            deltaLine={<span className="kpi-muted">{attributionNote} GHL&apos;s Facebook lead integration fills the three ids on new leads; a lead with none falls back to its tag or source.</span>}
            body={<AdTable preset="byad" views={table.views} rangeLabel={range.label} hookPrefix="byad" smallTestSpend={table.smallTestSpend} />}
            notes={[
              "Ad-id attributed: a contact with no usable Meta id stays in its tag / source fallback row here, while the account cards above place it on an account by source, form name or tag.",
              "Spend and Meta leads are the Meta object's own figures for the range at the grouping shown; a row that is not a Meta object at that level (a contact known only to its ad set or campaign, an id Meta never sent, or the tag / source fallback) shows — rather than $0, and its spend sits under the ads above it. Won is a count of opportunities that became won in the range, never a value; revenue = won × the enrollment value for the lead type.",
              matchNote,
              confidenceNote,
              smallNote,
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
