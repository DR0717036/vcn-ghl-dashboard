// The Marketing surfaces never say "Opportunity Value" (owner request
// 2026-12-17; docs/DECISIONS.md #112): the Marketing page for two ranges,
// the Marketing PDF in both themes, the NGT monthly PDF, and the Marketing
// section of both emails (the Sunday report and the Wednesday check-in, HTML
// and text). Dollar figures on the Marketing page are revenue from the
// enrollment values in config/marketing-business.json, never the value GHL
// carries on an opportunity. The sales sections of the emails keep the
// "Opportunity Value" label the brief requires, so only the Marketing
// section is checked there. Needs the dev server (npm run dev) and the
// AUTH_SECRET in .env; nothing is sent, narrative=0 skips the model call.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { before, describe, test } from "node:test";
import { encode } from "@auth/core/jwt";

const ROOT = path.resolve(import.meta.dirname, "..");
const BASE = (process.env.TEST_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const SECURE = BASE.startsWith("https://");
const COOKIE = SECURE ? "__Secure-authjs.session-token" : "authjs.session-token";
const FORBIDDEN = /opportunity value/i;

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
function envVar(name) {
  const line = fs
    .readFileSync(path.join(ROOT, ".env"), "utf8")
    .split(/\r?\n/)
    .find((l) => l.startsWith(name + "="));
  assert.ok(line, `${name} is missing from .env`);
  return line.slice(name.length + 1).trim().replace(/^["']|["']$/g, "");
}
const secret = envVar(process.env.TEST_AUTH_SECRET_VAR || "AUTH_SECRET");
const users = readJson("config/users.json");
const adminEmail = (users.admins ?? users.allowedEmails ?? [])[0];

let admin;
async function get(pathname) {
  const res = await fetch(BASE + pathname, { headers: { cookie: `${COOKIE}=${admin}` }, redirect: "manual" });
  return { status: res.status, text: await res.text() };
}
/** The text between the first occurrence of `from` and the next occurrence of `to` after it, case-insensitively (the emails print section headings in capitals). */
function slice(text, from, to, what) {
  const lower = text.toLowerCase();
  const a = lower.indexOf(from.toLowerCase());
  assert.ok(a >= 0, `${what}: the Marketing section heading "${from}" is missing`);
  const b = lower.indexOf(to.toLowerCase(), a + from.length);
  assert.ok(b > a, `${what}: the heading after the Marketing section ("${to}") is missing`);
  return text.slice(a, b);
}
const monthKey = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }).slice(0, 7);

before(async () => {
  let res;
  try {
    res = await fetch(BASE + "/login", { redirect: "manual" });
  } catch (err) {
    throw new Error(`No dashboard at ${BASE} (${err.message}). Start it with "npm run dev" or set TEST_BASE_URL.`);
  }
  assert.ok(res.status < 500, `The dashboard at ${BASE} answered ${res.status}`);
  admin = await encode({ token: { name: "no-opp-value test", email: adminEmail, sub: "test" }, secret, salt: COOKIE, maxAge: 1800 });
});

describe("Marketing surfaces never mention Opportunity Value", () => {
  for (const range of ["this_month", "last_month"]) {
    test(`the Marketing page · ${range}`, async () => {
      const r = await get(`/marketing?range=${range}`);
      assert.equal(r.status, 200, `the Marketing page answered ${r.status}`);
      assert.ok(r.text.includes('data-kpi="mkt-overview"') || r.text.includes("mkt-overview"), "the Marketing page did not render its Overview band");
      const hit = r.text.match(/.{0,80}opportunity value.{0,80}/i);
      assert.equal(hit, null, `the Marketing page mentions Opportunity Value: …${hit?.[0]}…`);
      assert.ok(!/ROAS on Opp/i.test(r.text), "the old ROAS on Opportunity Value tile is still on the page");
      assert.ok(!/data-mkt-g-value=/.test(r.text), "the funnel table still carries the Opportunity Value column hook");
    });
  }
  test("the Marketing PDF, both themes, and the NGT monthly PDF", async () => {
    for (const theme of ["dark", "light"]) {
      const pdf = await get(`/api/admin/marketing/pdf?range=this_month&theme=${theme}`);
      assert.equal(pdf.status, 200, `Marketing PDF (${theme}) answered ${pdf.status}`);
      assert.ok(pdf.text.startsWith("%PDF-"), `Marketing PDF (${theme}) is not a PDF`);
      assert.ok(!FORBIDDEN.test(pdf.text), `the Marketing PDF (${theme}) mentions Opportunity Value`);
    }
    const ngt = await get(`/api/admin/marketing/ngt-pdf?month=${monthKey()}`);
    assert.equal(ngt.status, 200, `NGT monthly PDF answered ${ngt.status}`);
    assert.ok(ngt.text.startsWith("%PDF-"), "NGT monthly PDF is not a PDF");
    assert.ok(!FORBIDDEN.test(ngt.text), "the NGT monthly PDF mentions Opportunity Value");
  });
  const EMAILS = [
    { report: "weekly", format: "html", from: "7 · Marketing (Meta ads)", to: "8 · Flags" },
    { report: "weekly", format: "text", from: "7. Marketing (Meta ads)", to: "\n8." },
    { report: "midweek", format: "html", from: "5 · Marketing (Meta ads)", to: "6 · Two tips" },
    { report: "midweek", format: "text", from: "5. Marketing (Meta ads)", to: "\n6." },
  ];
  for (const e of EMAILS) {
    test(`the Marketing section of the ${e.report === "weekly" ? "Sunday report" : "Wednesday check-in"} · ${e.format}`, async () => {
      const r = await get(`/api/admin/weekly-report?report=${e.report}&format=${e.format}&narrative=0`);
      assert.equal(r.status, 200, `the ${e.report} ${e.format} preview answered ${r.status}: ${r.text.slice(0, 200)}`);
      const section = slice(r.text, e.from, e.to, `${e.report} ${e.format}`);
      assert.ok(section.length > 200, `${e.report} ${e.format}: the Marketing section is suspiciously short (${section.length} chars)`);
      const hit = section.match(/.{0,80}opportunity value.{0,80}/i);
      assert.equal(hit, null, `${e.report} ${e.format}: the Marketing section mentions Opportunity Value: …${hit?.[0]}…`);
      assert.ok(!/ROAS on Opp/i.test(section), `${e.report} ${e.format}: the old ROAS on Opportunity Value line is still in the Marketing section`);
    });
  }
});
