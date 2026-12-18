// The rep dashboard must show the same numbers as the admin Program
// Submissions table (owner request 2026-11-25).
//
// Runs against a RUNNING dashboard (npm run dev, or TEST_BASE_URL) as the
// first admin in config/users.json. Two layers:
//   1. Functions: /api/admin/reconcile compares, for every rep on the roster
//      and for Today / This Week / This Month / Last Month, the admin row
//      (combined, CA 101, IAU App every semester, est. commission) with
//      every figure the rep pages compute for the same range (My
//      submissions; this month also My overview, My pace, the weekly
//      bounty). Any difference fails the test and is printed.
//   2. Rendered pages: for This Month and Last Month, the numbers in the
//      admin page's HTML (data-* hooks on the table cells) must equal the
//      numbers in /me's HTML for each rep.
//   3. Enrolled / Won cards (owner request 2026-12-07): the admin Army card
//      and every semester's card must equal the Won Opportunities section
//      (Became Won During Period) and the sum of the rep cards, and the
//      admin page HTML must show the same count.
//   4. Team pace card (owner request 2026-12-09): for This Month its
//      month-to-date headline, team quota and per-rep bars must equal the
//      Program Submissions table, every bar's Army + Veteran split and
//      per-user counts must add up, the bar for the period in progress must
//      equal the table total (This Week and This Month), the drilldown
//      behind that bar must list exactly that many rows, and the admin page
//      HTML must show the same month-to-date and per-rep numbers.
// A side-by-side table is printed for every range. Nothing here writes
// anywhere, and the secret and cookies are never printed.
//
//   npm test                 (TEST_BASE_URL defaults to http://localhost:3000)

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { before, describe, test } from "node:test";
import { encode } from "@auth/core/jwt";

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, (m) => "\\" + m);

const ROOT = path.resolve(import.meta.dirname, "..");
const BASE = (process.env.TEST_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const SECURE = BASE.startsWith("https://");
const COOKIE = SECURE ? "__Secure-authjs.session-token" : "authjs.session-token";
const RANGES = ["today", "this_week", "this_month", "last_month"];
const PAGE_RANGES = ["this_month", "last_month"];

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
function envVar(name) {
  const line = fs
    .readFileSync(path.join(ROOT, ".env"), "utf8")
    .split(/\r?\n/)
    .find((l) => l.startsWith(`${name}=`));
  if (!line) throw new Error(`${name} is not set in .env`);
  return line.slice(name.length + 1).trim().replace(/^"(.*)"$/, "$1");
}
const secret = envVar(process.env.TEST_AUTH_SECRET_VAR || "AUTH_SECRET");
const users = readJson("config/users.json");
const adminEmail = (users.admins ?? users.allowedEmails ?? [])[0];
assert.ok(adminEmail, "config/users.json lists no admin");

async function get(pathname, cookie) {
  const res = await fetch(BASE + pathname, { headers: { cookie: `${COOKIE}=${cookie}` }, redirect: "manual" });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, text, json };
}

const usd = (v) => (v === null || v === undefined ? "—" : `$${Number(v).toLocaleString("en-US")}`);
const num = (v) => (v === null || v === undefined ? "—" : String(v));
const pad = (s, w) => String(s).padEnd(w);

function printReport(r) {
  const lines = [`\n  ${r.label} · data as of ${r.asOf ?? "never synced"}`];
  lines.push(`  ${pad("Rep", 18)}${pad("admin table", 30)}${pad("rep pages", 30)}result`);
  for (const row of r.rows) {
    const a = `${num(row.admin.combined)} (A ${num(row.admin.army)} + V ${num(row.admin.veteran)}) ${usd(row.admin.commission)}`;
    const b = `${num(row.rep.combined)} (A ${num(row.rep.army)} + V ${num(row.rep.veteran)}) ${usd(row.rep.commission)}`;
    lines.push(`  ${pad(row.name, 18)}${pad(a, 30)}${pad(b, 30)}${row.diffs.length === 0 ? "match" : "DIFF: " + row.diffs.join("; ")}`);
  }
  console.log(lines.join("\n"));
}

let admin;
let reports = {};
before(async () => {
  let res;
  try {
    res = await fetch(BASE + "/login", { redirect: "manual" });
  } catch (err) {
    throw new Error(`No dashboard at ${BASE} (${err.message}). Start it with "npm run dev" or set TEST_BASE_URL.`);
  }
  assert.ok(res.status < 500, `The dashboard at ${BASE} answered ${res.status}`);
  admin = await encode({ token: { name: "reconcile test", email: adminEmail, sub: "test" }, secret, salt: COOKIE, maxAge: 1800 });
  const r = await get("/api/admin/reconcile?range=all", admin);
  assert.equal(r.status, 200, r.text.slice(0, 300));
  assert.ok(r.json?.ok, "reconcile route did not answer ok");
  for (const rep of r.json.reports) reports[rep.range] = rep;
});

describe("admin Program Submissions row = rep pages (same functions, every range)", () => {
  for (const key of RANGES) {
    test(key, () => {
      const r = reports[key];
      assert.ok(r, `no report for ${key}`);
      printReport(r);
      assert.ok(r.rows.length > 0, "no rep on the roster");
      for (const row of r.rows) assert.deepEqual(row.diffs, [], `${row.name} · ${r.label}: ${row.diffs.join("; ")}`);
    });
  }
});

const attr = (html, re, what) => {
  const m = html.match(re);
  assert.ok(m, `${what}: hook not found in the page (${re})`);
  return m[1] === "" ? null : Number(m[1]);
};

describe("admin Enrolled / Won cards = Won Opportunities section = rep cards (same list, every range)", () => {
  for (const key of RANGES) {
    test(key, () => {
      const r = reports[key];
      assert.ok(r, `no report for ${key}`);
      assert.ok(Array.isArray(r.won) && r.won.length >= 2, "no won checks in the report");
      const lines = [`\n  ${r.label} · Enrolled / Won`];
      for (const w of r.won) {
        const ws = w.wonSection ? `${w.wonSection.count} / ${usd(w.wonSection.value)} (${w.wonSection.source})` : "n/a";
        lines.push(`  ${pad(w.title, 28)}card ${w.card.count} / ${usd(w.card.value)} · Won section ${ws} · rep pages ${w.reps.map((x) => `${x.name} ${x.repPage}`).join(", ")}${w.offRoster ? ` + off-roster ${w.offRoster}` : ""} · ${w.diffs.length === 0 ? "match" : "DIFF: " + w.diffs.join("; ")}`);
      }
      console.log(lines.join("\n"));
      for (const w of r.won) assert.deepEqual(w.diffs, [], `${w.title} · ${r.label}: ${w.diffs.join("; ")}`);
    });
  }
});

describe("admin Team pace card = Program Submissions table = its own bars and drilldown", () => {
  for (const key of ["this_week", "this_month"]) {
    test(key, async () => {
      const r = reports[key];
      assert.ok(r, `no report for ${key}`);
      const t = r.teamPace;
      assert.ok(t, "no Team pace check in the report");
      const lines = [`\n  ${r.label} · Team pace`];
      lines.push(`  month to date ${num(t.mtd)} · table Team total ${num(t.tableTotal)} · team quota ${t.quota} · table quotas ${t.quotaSum} · ${t.barsChecked} bars checked`);
      for (const x of t.reps) lines.push(`  ${pad(x.name, 18)}card ${x.card}/${x.quotaCard}  table ${x.table}/${x.quotaTable}`);
      if (t.bar) lines.push(`  ${t.bar.view} · ${t.bar.label}: bar ${num(t.bar.count)} · table ${num(t.bar.table)}`);
      lines.push(`  ${t.diffs.length === 0 ? "match" : "DIFF: " + t.diffs.join("; ")}`);
      console.log(lines.join("\n"));
      assert.deepEqual(t.diffs, [], `Team pace · ${r.label}: ${t.diffs.join("; ")}`);
      // The bar's drilldown lists exactly the rows the bar counts (read-only; contact details come from the cache or GHL GET /contacts/{id}).
      assert.ok(t.bar, "no bar for the period in progress");
      const d = await get(`/api/drilldown?kind=teamSubs&range=custom&from=${t.bar.from}&to=${t.bar.to}`, admin);
      assert.equal(d.status, 200, d.text.slice(0, 300));
      assert.ok(d.json?.ok, "team drilldown did not answer ok");
      assert.equal(d.json.count, t.bar.count, `${t.bar.view} · ${t.bar.label}: the bar shows ${t.bar.count}, its drilldown lists ${d.json.count} rows`);
    });
  }
});

describe("Marketing page (Meta ads) = dashboard counts (New Leads, Appointments Booked, Program Submissions, Became Won) and its own rows", () => {
  for (const key of RANGES) {
    test(key, async () => {
      const r = reports[key];
      assert.ok(r, `no report for ${key}`);
      const m = r.marketing;
      assert.ok(m, "no Marketing check in the report");
      console.log(`\n  ${r.label} · Marketing: leads ${m.leads.page}/${num(m.leads.dashboard)} · appts ${m.appointments.page}/${num(m.appointments.dashboard)} · subs ${m.submissions.page}/${num(m.submissions.dashboard)} · won ${m.enrollments.page}/${num(m.enrollments.dashboard)} · spend ${usd(Math.round(m.spend.campaigns))} (accounts ${usd(Math.round(m.spend.accounts))}) · mapped subs ${m.mapped.submissions} · pages ${m.accounts.map((a) => `${a.label} ${usd(Math.round(a.spend))}`).join(", ") || "none"}`);
      console.log(`  ${r.label} · By ad: ${["ad", "adset", "campaign"].map((v) => `${v} ${m.byAd[v].rows} rows, ${m.byAd[v].leads} leads / ${m.byAd[v].submissions} subs / ${m.byAd[v].won} won`).join(" · ")}`);
      assert.deepEqual(m.diffs, [], `Marketing · ${r.label}: ${m.diffs.join("; ")}`);
      if (PAGE_RANGES.includes(key)) {
        // The rendered page carries the same figures: each campaign row and the mapped total; the funnel headline; the drilldown behind the mapped submissions.
        const page = await get(`/marketing?range=${key}`, admin);
        assert.equal(page.status, 200, `Marketing page answered ${page.status}`);
        for (const g of m.groups) {
          const id = g.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const row = page.text.match(new RegExp(`data-mkt-group="${id}"[^>]*data-mkt-g-spend="([\\d.]+)"[^>]*data-mkt-g-leads="(\\d+)"[^>]*data-mkt-g-appts="(\\d+)"[^>]*data-mkt-g-subs="(\\d+)"[^>]*data-mkt-g-won="(\\d+)"`));
          assert.ok(row, `${g.label}: no funnel row in the Marketing page HTML`);
          assert.equal(Number(row[1]), Number(g.spend.toFixed(2)), `${g.label} · ${r.label}: page spend ${row[1]}, function ${g.spend.toFixed(2)}`);
          assert.equal(Number(row[2]), g.leads, `${g.label} · ${r.label}: page leads ${row[2]}, function ${g.leads}`);
          assert.equal(Number(row[3]), g.appointments, `${g.label} · ${r.label}: page appointments ${row[3]}, function ${g.appointments}`);
          assert.equal(Number(row[4]), g.submissions, `${g.label} · ${r.label}: page submissions ${row[4]}, function ${g.submissions}`);
          assert.equal(Number(row[5]), g.enrollments, `${g.label} · ${r.label}: page enrollments ${row[5]}, function ${g.enrollments}`);
        }
        assert.equal(attr(page.text, /data-mkt-funnel-subs="(\d*)"/, "Marketing funnel submissions"), m.mapped.submissions, `Marketing · ${r.label}: funnel headline submissions differ from the mapped total`);
        assert.equal(attr(page.text, /data-mkt-funnel-won="(\d*)"/, "Marketing funnel enrollments"), m.mapped.enrollments, `Marketing · ${r.label}: funnel headline enrollments differ from the mapped total`);
        const spendHook = page.text.match(/data-mkt-funnel-spend="([\d.]+)"/);
        assert.ok(spendHook, "no funnel spend hook");
        assert.equal(Number(spendHook[1]), Number(m.mapped.spend.toFixed(2)), `Marketing · ${r.label}: funnel headline spend ${spendHook[1]}, function ${m.mapped.spend.toFixed(2)}`);
        // The page rows (ad accounts) on the rendered page carry the same spend and Meta leads.
        for (const a of m.accounts) {
          const id = a.masked.split("").map((ch) => (/[.*+?^${}()|[\]\\]/.test(ch) ? "\\" + ch : ch)).join("");
          const row = page.text.match(new RegExp(`data-mkt-account="${id}"[^>]*data-mkt-a-spend="([\\d.]+)"[^>]*data-mkt-a-leads="(\\d+)"`));
          assert.ok(row, `${a.label}: no page row in the Marketing page HTML`);
          assert.equal(Number(row[1]), Number(a.spend.toFixed(2)), `${a.label} · ${r.label}: page spend ${row[1]}, function ${a.spend.toFixed(2)}`);
          assert.equal(Number(row[2]), a.metaLeads, `${a.label} · ${r.label}: page Meta leads ${row[2]}, function ${a.metaLeads}`);
        }
        const d = await get(`/api/drilldown?kind=meta&which=subs&group=mapped&range=${key}`, admin);
        assert.equal(d.status, 200, d.text.slice(0, 300));
        assert.equal(d.json?.count, m.mapped.submissions, `Marketing · ${r.label}: the mapped submissions drilldown lists ${d.json?.count} rows, the page ${m.mapped.submissions}`);
        // The By ad table (rendered in its default "by ad" grouping) adds up to the funnel on the page too.
        const byAd = page.text.match(/data-mkt-byad-spend="([\d.]+)"[^>]*data-mkt-byad-leads="(\d+)"[^>]*data-mkt-byad-subs="(\d+)"[^>]*data-mkt-byad-won="(\d+)"/);
        assert.ok(byAd, "no By ad totals row in the Marketing page HTML");
        assert.equal(Number(byAd[2]), m.leads.page, `By ad · ${r.label}: page leads ${byAd[2]}, funnel ${m.leads.page}`);
        assert.equal(Number(byAd[3]), m.submissions.page, `By ad · ${r.label}: page submissions ${byAd[3]}, funnel ${m.submissions.page}`);
        assert.equal(Number(byAd[4]), m.enrollments.page, `By ad · ${r.label}: page wons ${byAd[4]}, funnel ${m.enrollments.page}`);
        assert.equal(Number(byAd[1]), Number(m.byAd.ad.spend.toFixed(2)), `By ad · ${r.label}: page spend ${byAd[1]}, function ${m.byAd.ad.spend.toFixed(2)}`);
        assert.ok(/data-mkt-dups="\d+"/.test(page.text), "no Possible duplicates card in the Marketing page HTML");
        const byAdStart = page.text.indexOf('data-kpi="mkt-byad-card"');
        assert.ok(byAdStart >= 0, "no By ad card in the Marketing page HTML");
        assert.ok(!/Opportunity Value/.test(page.text.slice(byAdStart, page.text.indexOf('data-kpi="mkt-dups"'))), "the By ad card must not mention Opportunity Value");
        // The Army vs Veteran split cards (decision #108): every account card in the HTML equals the function, the cards add up to the All accounts card, and the All card plus the contacts outside the cards equal the funnel.
        const cards = [...page.text.matchAll(/data-mkt-sp-spend="([\d.]+)" data-mkt-sp-leads="(\d+)" data-mkt-sp-subs="(\d+)" data-mkt-sp-won="(\d+)" data-mkt-sp-lost="(\d+)" data-mkt-sp-revenue="([\d.]+)" data-mkt-sp-army-spend="([\d.]+)" data-mkt-sp-vet-spend="([\d.]+)" data-mkt-sp-unattr-spend="([\d.]+)" data-mkt-sp-gap-spend="([\d.]+)" data-mkt-sp-fallback-spend="([\d.]+)" data-mkt-sp-tr-spend="([\d.]+)" data-mkt-sp-tr-won="(\d+)" data-mkt-sp-ngt-earned="([\d.]*)"(?: data-mkt-days-won-army="[\d.]*" data-mkt-days-won-vet="[\d.]*" data-mkt-days-won-all="[\d.]*")? data-mkt-sp-attr-ad="\d+" data-mkt-sp-attr-coarse="\d+" data-mkt-sp-attr-placed="\d+" data-mkt-split-account="([^"]+)"/g)].map((x) => ({ spend: Number(x[1]), leads: Number(x[2]), submissions: Number(x[3]), won: Number(x[4]), lost: Number(x[5]), revenue: Number(x[6]), armySpend: Number(x[7]), vetSpend: Number(x[8]), unattrSpend: Number(x[9]), gapSpend: Number(x[10]), fallbackSpend: Number(x[11]), trailingSpend: Number(x[12]), trailingWon: Number(x[13]), ngtEarned: x[14] === "" ? null : Number(x[14]), masked: x[15] }));
        const s = m.split;
        assert.ok(s, "no split check in the reconcile report");
        assert.equal(cards.length, s.accounts.length + 1, `split cards · ${r.label}: ${cards.length} cards in the HTML, ${s.accounts.length + 1} in the function`);
        const allCard = cards.find((c) => c.masked === "all");
        assert.ok(allCard, "no All accounts card in the Marketing page HTML");
        for (const fc of s.accounts) {
          const pc = cards.find((c) => c.masked === fc.masked);
          assert.ok(pc, `${fc.label}: no split card in the Marketing page HTML`);
          for (const k of ["leads", "submissions", "won", "lost"]) assert.equal(pc[k], fc[k], `${fc.label} · ${r.label}: page ${k} ${pc[k]}, function ${fc[k]}`);
          for (const k of ["spend", "revenue", "armySpend", "vetSpend", "unattrSpend"]) assert.ok(Math.abs(pc[k] - fc[k]) < 0.011, `${fc.label} · ${r.label}: page ${k} ${pc[k]}, function ${fc[k]}`);
        }
        const accCards = cards.filter((c) => c.masked !== "all");
        for (const k of ["leads", "submissions", "won", "lost"]) assert.equal(accCards.reduce((a, c) => a + c[k], 0), allCard[k], `split cards · ${r.label}: account cards' ${k} do not add up to the All accounts card`);
        for (const k of ["spend", "revenue", "armySpend", "vetSpend", "unattrSpend"]) assert.ok(Math.abs(accCards.reduce((a, c) => a + c[k], 0) - allCard[k]) < 0.011 * (accCards.length + 1), `split cards · ${r.label}: account cards' ${k} do not add up to the All accounts card`);
        assert.ok(Math.abs(allCard.armySpend + allCard.vetSpend + allCard.unattrSpend - allCard.spend) < 0.011, `split cards · ${r.label}: Army + Veteran + unattributed spend differ from the All card's spend`);
        const outside = page.text.match(/data-mkt-outside-leads="(\d+)" data-mkt-outside-subs="(\d+)" data-mkt-outside-won="(\d+)"/);
        assert.ok(outside, "no outside-the-cards note in the Marketing page HTML");
        assert.equal(allCard.leads + Number(outside[1]), m.leads.page, `split cards · ${r.label}: All card leads ${allCard.leads} plus outside ${outside[1]} differ from the funnel's ${m.leads.page}`);
        assert.equal(allCard.submissions + Number(outside[2]), m.submissions.page, `split cards · ${r.label}: All card submissions plus outside differ from the funnel`);
        assert.equal(allCard.won + Number(outside[3]), m.enrollments.page, `split cards · ${r.label}: All card wons plus outside differ from the funnel`);
        assert.ok(Math.abs(allCard.spend - m.byAd.ad.spend) < 0.06, `split cards · ${r.label}: All card spend ${allCard.spend} differs from the ad-level spend ${m.byAd.ad.spend.toFixed(2)}`);
        const ngtHook = page.text.match(/data-mkt-ngt-spend="([\d.]+)" data-mkt-ngt-vet-spend="([\d.]+)" data-mkt-ngt-vet-won="(\d+)" data-mkt-ngt-months="(\d+)"/);
        assert.ok(ngtHook, "no NGT card in the Marketing page HTML");
        assert.ok(Math.abs(Number(ngtHook[1]) - s.ngt.spend) < 0.011, `NGT · page spend ${ngtHook[1]}, function ${s.ngt.spend.toFixed(2)}`);
        assert.ok(Math.abs(Number(ngtHook[2]) - s.ngt.vetSpend) < 0.011, `NGT · page Veteran spend ${ngtHook[2]}, function ${s.ngt.vetSpend.toFixed(2)}`);
        assert.equal(Number(ngtHook[3]), s.ngt.vetWon, "NGT · page Veteran won differs from the function");
        assert.equal(Number(ngtHook[4]), s.ngt.months, "NGT · page month count differs from the function");
        const months = [...page.text.matchAll(/data-mkt-ngt-month="[^"]+" data-mkt-ngt-m-spend="([\d.]+)"/g)].map((x) => Number(x[1]));
        assert.equal(months.length, s.ngt.months, "NGT · month rows in the HTML differ from the function");
        assert.ok(Math.abs(months.reduce((a, b) => a + b, 0) - Number(ngtHook[1])) < 0.011 * (months.length + 1), "NGT · the month rows do not add up to the headline");
        const splitStart = page.text.indexOf('id="mkt-split"');
        const ngtStart = page.text.indexOf('id="mkt-ngt-band"');
        const funnelStart = page.text.indexOf('id="mkt-funnel"');
        assert.ok(splitStart >= 0 && ngtStart > splitStart && funnelStart > ngtStart, "the split, NGT and funnel bands are not in order in the Marketing page HTML");
        assert.ok(!/Opportunity Value/.test(page.text.slice(splitStart, funnelStart)), "the split cards, active ads, enrollments by ad and NGT bands must not mention Opportunity Value");
        assert.ok(/data-mkt-active-rows="\d+"/.test(page.text) && /data-mkt-enroll-won="\d+"/.test(page.text), "no Active ads / Enrollments by ad tables in the Marketing page HTML");
        // Every per-ad table on the page (decision #110) carries data-ad-* hooks on each row; the same ad id must show the same leads, type split, submissions, wons and Meta leads in every table, and match the functions.
        const adRows = [...page.text.matchAll(/data-ad-row="ad:(\d+)" data-ad-id="\d+" data-ad-leads="(\d+)" data-ad-army="(\d+)" data-ad-vet="(\d+)" data-ad-unknown="(\d+)" data-ad-subs="(\d+)" data-ad-won="(\d+)" data-ad-meta-leads="(\d*)"/g)].map((x) => ({ id: x[1], leads: Number(x[2]), army: Number(x[3]), veteran: Number(x[4]), unknown: Number(x[5]), submissions: Number(x[6]), won: Number(x[7]), metaLeads: x[8] === "" ? null : Number(x[8]) }));
        assert.ok(adRows.length >= m.adTables.ads, `only ${adRows.length} ad rows in the page HTML for ${m.adTables.ads} ads`);
        const seen = new Map();
        for (const row of adRows) {
          const prev = seen.get(row.id);
          if (prev) assert.deepEqual(row, prev, `ad ${row.id} shows different figures in two tables on the Marketing page`);
          else seen.set(row.id, row);
          assert.equal(row.army + row.veteran + row.unknown, row.leads, `ad ${row.id}: Army + Veteran + unknown differ from its leads`);
        }
        for (const fr of m.adTables.rows) {
          const pr = seen.get(fr.id);
          assert.ok(pr, `ad ${fr.id}: in the functions but not in the page HTML`);
          for (const k of ["leads", "army", "veteran", "unknown", "submissions", "won", "metaLeads"]) assert.equal(pr[k], fr[k], `ad ${fr.id} · ${r.label}: page ${k} ${pr[k]}, function ${fr[k]}`);
        }
        assert.equal(m.adTables.agree, m.adTables.active + m.adTables.enrollments + m.adTables.cohort + m.adTables.fatigueCompared + m.adTables.ads, `${r.label}: not every row of the other ad tables agreed with the unified rows (${m.adTables.agree} agreed)`);
        assert.ok(/data-mkt-perad-rows="\d+"/.test(page.text) && /data-mkt-cohort-rows="\d+"/.test(page.text) && /data-mkt-fatigue-rows="\d+"/.test(page.text) && /data-mkt-repad-rows="\d+"/.test(page.text), "no Funnel per ad / Cohort / Fatigue / Rep by ad tables in the Marketing page HTML");
        const unknownWons = page.text.match(/data-mkt-unknown-wons="(\d+)"/);
        assert.ok(unknownWons, "no unknown-type wons list in the Marketing page HTML");
        assert.equal(Number(unknownWons[1]), m.adTables.unknownWons, "unknown-type wons on the page differ from the function");
        const earnHook = page.text.match(/data-mkt-ngt-earnings="([\d.]*)"/);
        assert.ok(earnHook, "no NGT earnings hook in the Marketing page HTML");
        if (s.ngt.earnings !== null) assert.ok(Math.abs(Number(earnHook[1]) - s.ngt.earnings) < 0.011, `NGT earned · page ${earnHook[1]}, function ${s.ngt.earnings}`);
        const noLead = page.text.match(/data-mkt-sp-nolead-spend="([\d.]+)" data-mkt-sp-spend="[\d.]+"[^>]*data-mkt-split-account="all"/);
        assert.ok(noLead, "no no-lead spend hook on the All accounts card");
        assert.ok(Math.abs(Number(noLead[1]) - s.all.noLeadSpend) < 0.011, `All accounts · no-lead spend page ${noLead[1]}, function ${s.all.noLeadSpend}`);
        assert.ok(page.text.includes("Per-ad attribution complete from"), "the attribution note is missing from the Marketing page");
        // Placement (decision #111): each card's attribution hooks equal the functions, and the page's placement counts equal the functions'.
        for (const c of [...s.accounts, s.all]) {
          const re = new RegExp(`data-mkt-sp-attr-ad="(\\d+)" data-mkt-sp-attr-coarse="(\\d+)" data-mkt-sp-attr-placed="(\\d+)" data-mkt-split-account="${escapeRe(c.masked)}"`);
          const hit = page.text.match(re);
          assert.ok(hit, `no attribution hooks for the ${c.label} card`);
          assert.deepEqual([Number(hit[1]), Number(hit[2]), Number(hit[3])], [c.attributedAd, c.attributedCoarse, c.placed], `${c.label} · ${r.label}: attributed leads on the page differ from the functions`);
          assert.equal(Number(hit[1]) + Number(hit[2]) + Number(hit[3]), c.leads, `${c.label}: attributed leads do not add up to the card's leads`);
        }
        const pl = page.text.match(/data-mkt-placement-page="(\d+)" data-mkt-placement-source="(\d+)" data-mkt-placement-tag="(\d+)" data-mkt-placement-none="(\d+)"/);
        assert.ok(pl, "no placement counts in the Marketing page HTML");
        assert.deepEqual(pl.slice(1, 5).map(Number), [s.placement.page, s.placement.source, s.placement.tag, s.placement.none], `placement counts · ${r.label}: page vs functions`);
        assert.equal(Number(pl[4]), Number(outside[1]), "the Unplaced row differs from the 'none' placement count");
        const enrollTotal = page.text.match(/data-mkt-enroll-total-won="(\d+)"/);
        assert.ok(enrollTotal, "no Enrollments by ad total in the Marketing page HTML");
        assert.equal(Number(enrollTotal[1]), m.enrollments.page, `Enrollments by ad · ${r.label}: total won ${enrollTotal[1]} differs from the funnel's ${m.enrollments.page}`);
        // The PDF exports: server-drawn, admins only.
        const pdf = await get(`/api/admin/marketing/pdf?range=${key}`, admin);
        assert.equal(pdf.status, 200, `Marketing PDF answered ${pdf.status}`);
        assert.ok(pdf.text.startsWith("%PDF-1.4"), "the Marketing PDF does not start with a PDF header");
        assert.ok(!/Opportunity Value/.test(pdf.text), "the Marketing PDF must not mention Opportunity Value");
        const noCookie = await fetch(BASE + "/api/admin/marketing/pdf?range=this_month", { redirect: "manual" });
        assert.ok([401, 403, 302, 307].includes(noCookie.status), `the Marketing PDF must refuse a visitor who is not signed in (answered ${noCookie.status})`);
      }
    });
  }

  test("NGT monthly PDF: the latest month downloads as a PDF, a month before the funder is refused", async () => {
    const r = reports["this_month"];
    const months = r?.marketing?.split?.ngt?.months ?? 0;
    assert.ok(months > 0, "the reconcile report lists no NGT month");
    const now = new Date();
    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const pdf = await get(`/api/admin/marketing/ngt-pdf?month=${key}`, admin);
    assert.equal(pdf.status, 200, `NGT monthly PDF answered ${pdf.status}`);
    assert.ok(pdf.text.startsWith("%PDF-1.4"), "the NGT monthly PDF does not start with a PDF header");
    assert.ok(!/Opportunity Value/.test(pdf.text), "the NGT monthly PDF must not mention Opportunity Value");
    const before = await get("/api/admin/marketing/ngt-pdf?month=2026-01", admin);
    assert.equal(before.status, 404, `a month before the funder's first day answered ${before.status}, not 404`);
    const bad = await get("/api/admin/marketing/ngt-pdf?month=nope", admin);
    assert.equal(bad.status, 400, `a malformed month answered ${bad.status}, not 400`);
  });
});

describe("per semester: admin table = rep page = ledger (decision #117)", () => {
  for (const key of RANGES) {
    test(key, () => {
      const r = reports[key];
      assert.ok(r, `no report for ${key}`);
      assert.ok(Array.isArray(r.semesters) && r.semesters.length >= 2, `the report lists ${r.semesters?.length ?? 0} semesters`);
      const keys = r.semesters.map((s) => s.key);
      assert.ok(keys.includes("SS2-2027"), `Spring Session 2 is missing from the semester checks (${keys.join(", ")})`);
      assert.ok(keys.includes("SS1-2027"), `Spring Session 1 is missing from the semester checks (${keys.join(", ")})`);
      const lines = [`\n  ${r.label} · semesters (defaults: submissions ${r.semesterDefaults.submissions}, outcomes ${r.semesterDefaults.outcomes}${r.semesterDefaults.through ? ` through ${r.semesterDefaults.through}` : ""})`];
      for (const s of r.semesters) {
        lines.push(`  ${pad(s.label, 18)}default for ${s.defaultFor ?? "—"} · submitted admin ${s.adminSubmitted ?? "—"} / ledger ${s.ledgerSubmitted} · accepted ${s.adminAccepted ?? "—"} · excluded ${s.excludedContacts} · ${s.diffs.length === 0 ? "match" : "DIFF: " + s.diffs.join("; ")}`);
        assert.deepEqual(s.diffs, [], `${s.label} · ${r.label}: ${s.diffs.join("; ")}`);
      }
      console.log(lines.join("\n"));
      // The defaults follow the config rule: submissions on its configured semester; outcomes on the first semester through its last day, then the next.
      const cfg = readJson("config/ghl-mapping.json").semesters?.defaults;
      assert.ok(cfg, "config/ghl-mapping.json has no semesters.defaults block");
      assert.equal(r.semesterDefaults.submissions, cfg.submissions);
      const todayNy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      const expectedOutcomes = cfg.outcomes.through && todayNy > cfg.outcomes.through ? (cfg.outcomes.then ?? cfg.outcomes.key) : cfg.outcomes.key;
      assert.equal(r.semesterDefaults.outcomes, expectedOutcomes, `outcomes default today (${todayNy})`);
    });
  }
});

describe("Claimed NGT Won stages: wons there are Enrolled / Won for the semester, counted once (decision #118)", () => {
  test("every status-won opportunity in a Claimed stage with a semester sits in that semester's list exactly once; open ones are never counted", () => {
    const r = reports.this_month;
    assert.ok(r?.claimed, "the report has no claimed block");
    const c = r.claimed;
    const lines = ["\n  Claimed NGT Won stages (all history)"];
    for (const st of c.stages) lines.push(`  ${pad(st.stageName, 40)}for ${pad(st.semesterKey ?? st.groupKey ?? "—", 10)}in stage ${st.inStage} (won ${st.statusWon}, open ${st.open}) · counted here by the rule ${st.wonHere} · won in Enrolled Won then moved here ${st.wonThenMovedHere}${st.inSemesterList === null ? "" : ` · in the semester list ${st.inSemesterList}`}`);
    for (const sm of c.semesters) lines.push(`  ${pad(sm.label, 40)}all-time won ${sm.allTime} = Enrolled Won ${sm.inEnrolledWon} + Claimed ${sm.inClaimed}`);
    if (c.openInClaimed.length) lines.push(`  open in a Claimed stage (not counted): ${c.openInClaimed.map((o) => `${o.name ?? o.opportunityId} (${o.stageName})`).join("; ")}`);
    console.log(lines.join("\n"));
    assert.ok(c.stages.length >= 1, "no Claimed NGT Won stage was found in the pipelines dump");
    assert.deepEqual(c.duplicates, [], `opportunities in two semesters' lists: ${c.duplicates.join("; ")}`);
    for (const st of c.stages.filter((x) => x.semesterKey)) assert.equal(st.inSemesterList, st.statusWon, `${st.stageName}: ${st.statusWon} status-won in the stage, ${st.inSemesterList} in the semester list`);
    for (const sm of c.semesters) assert.equal(sm.allTime, sm.inEnrolledWon + sm.inClaimed, `${sm.label}: all-time list does not split into Enrolled Won + Claimed`);
    assert.deepEqual(c.diffs, [], c.diffs.join("; "));
  });
});

describe("rendered admin page = rendered /me (HTML hooks)", () => {
  for (const key of PAGE_RANGES) {
    test(key, async () => {
      const r = reports[key];
      assert.ok(r, `no report for ${key}`);
      const adminPage = await get(`/?range=${key}`, admin);
      assert.equal(adminPage.status, 200, `admin page answered ${adminPage.status}`);
      // The two Enrolled / Won cards on the page (Army, and the outcomes-default semester the report names) show the reconciled counts.
      const semList = readJson("config/ghl-mapping.json").semesters?.list ?? [];
      const outcomesSemester = semList.find((s) => s.key === r.semesterDefaults?.outcomes);
      assert.ok(outcomesSemester, `the report names no outcomes default semester (${JSON.stringify(r.semesterDefaults)})`);
      for (const w of r.won.filter((x) => x.key === "wonArmy" || x.key === outcomesSemester.wonKey)) {
        const id = w.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const count = attr(adminPage.text, new RegExp(`data-kpi="${id}"[\\s\\S]*?data-won-count="(\\d+)"`), `${w.title} card`);
        assert.equal(count, w.card.count, `${w.title} · ${r.label}: the admin page shows ${count}, the function ${w.card.count}`);
      }
      if (key === "this_month" && r.teamPace) {
        // The Team pace card on the page shows the reconciled month-to-date total and each rep's bar.
        const mtd = attr(adminPage.text, /data-kpi="teamPace"[\s\S]*?data-team-pace-mtd="(\d*)"/, "Team pace headline");
        assert.equal(mtd, r.teamPace.mtd, `Team pace · ${r.label}: the admin page shows ${mtd}, the function ${r.teamPace.mtd}`);
        for (const x of r.teamPace.reps) {
          const id = x.userId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const bar = attr(adminPage.text, new RegExp(`data-team-rep="${id}"[^>]*data-team-rep-mtd="(\\d+)"`), `${x.name} Team pace bar`);
          assert.equal(bar, x.table, `${x.name}: the Team pace bar shows ${bar}, the Program Submissions row ${x.table}`);
        }
        // The team quota on the page is the sum of the per-rep quota hooks (a manager's is 0: no quota, owner decision 2026-12-10), and equals the function's.
        const quotaHook = attr(adminPage.text, /data-kpi="teamPace"[\s\S]*?data-team-pace-quota="(\d*)"/, "Team pace quota");
        const repQuotas = [...adminPage.text.matchAll(/data-team-rep="[^"]*"[^>]*data-team-rep-quota="(\d+)"/g)].map((m) => Number(m[1]));
        assert.equal(repQuotas.length, r.teamPace.reps.length, `Team pace: ${repQuotas.length} rep rows on the page, ${r.teamPace.reps.length} in the report`);
        assert.equal(quotaHook, repQuotas.reduce((t, q) => t + q, 0), `Team pace · ${r.label}: the page's team quota ${quotaHook} is not the sum of its rep rows (${repQuotas.join(" + ")})`);
        assert.equal(quotaHook, r.teamPace.quota, `Team pace · ${r.label}: the page's team quota ${quotaHook}, the function's ${r.teamPace.quota}`);
      }
      for (const row of r.rows) {
        const id = row.userId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const cell = adminPage.text.match(new RegExp(`data-user="${id}"[^>]*data-ca101="(\\d+)"[^>]*data-iau-all="(\\d+)"[^>]*data-combined="(\\d+)"`));
        assert.ok(cell, `${row.name}: no Program Submissions row in the admin page HTML`);
        const [, ca101, iauAll, combined] = cell.map(Number);
        const commissionCell = adminPage.text.match(new RegExp(`data-user="${id}"[^>]*data-commission="(-?[\\d.]*)"`));
        assert.ok(commissionCell, `${row.name}: no commission cell in the admin page HTML`);
        const commission = commissionCell[1] === "" ? null : Number(commissionCell[1]);
        const me = await get(`/me?as=${encodeURIComponent(row.userId)}&range=${key}`, admin);
        assert.equal(me.status, 200, `/me for ${row.name} answered ${me.status}`);
        const meCombined = attr(me.text, /data-me-combined="(\d*)"/, `${row.name} /me combined`);
        assert.equal(meCombined, combined, `${row.name} · ${r.label}: admin table Combined ${combined}, /me Combined submissions ${meCombined}`);
        assert.equal(combined, row.admin.combined, `${row.name}: the admin HTML (${combined}) differs from the admin function (${row.admin.combined})`);
        const meCommission = attr(me.text, /data-me-commission-range="(-?[\d.]*)"/, `${row.name} /me est. commission line`);
        assert.equal(meCommission, commission, `${row.name} · ${r.label}: admin commission cell ${usd(commission)}, /me est. commission line ${usd(meCommission)}`);
        if (key === "this_month") {
          const mode = me.text.match(/data-me-overview-mode="(momentum|commission)"/);
          assert.ok(mode, `${row.name}: no My overview card in /me`);
          if (mode[1] === "momentum") {
            // Card 1 shows the Army / Veteran tiles only in momentum mode; in commission mode the split is still checked at function level above.
            assert.equal(attr(me.text, /data-me-split-army="(\d*)"/, `${row.name} /me Army tile`), ca101, `${row.name}: Army tile differs from the admin CA 101 cell (${ca101})`);
            assert.equal(attr(me.text, /data-me-split-veteran="(\d*)"/, `${row.name} /me Veteran tile`), iauAll, `${row.name}: Veteran tile differs from the admin IAU App cell (${iauAll})`);
          }
          assert.equal(attr(me.text, /data-me-milestone-mtd="(\d*)"/, `${row.name} /me Next milestone`), combined, `${row.name}: Next milestone count differs from the admin Combined cell (${combined})`);
          assert.equal(attr(me.text, /data-me-pace-mtd="(\d*)"/, `${row.name} /me My pace`), combined, `${row.name}: My pace month-to-date differs from the admin Combined cell (${combined})`);
          assert.equal(attr(me.text, /data-me-commission-mtd="(-?[\d.]*)"/, `${row.name} /me My pace commission`), commission, `${row.name}: My pace commission differs from the admin commission cell (${usd(commission)})`);
          assert.equal(attr(me.text, /data-me-rank="(\d*)"/, `${row.name} /me rank`), row.admin.rank, `${row.name}: /me rank differs from the admin table order (#${row.admin.rank})`);
        }
      }
    });
  }
});
