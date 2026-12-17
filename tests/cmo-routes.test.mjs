// CMO mode against a RUNNING dashboard (docs/DECISIONS.md #109): the Ask AI
// page and the three CMO routes answer an admin, give a signed-in rep 404
// (the page does not exist for them) and a visitor 401 / the login page;
// the prompt dry run stays under the cap on live data; a save with missing
// fields is refused (a real save would append to config/cmo-context.md, so
// the append itself is covered by tests/cmo.test.mjs on a temp file); the
// CMO PDF, the Marketing PDF and the NGT monthly PDF render in both the dark
// and the white print theme and differ. No call to the Anthropic API is
// made here. Cookies are minted the way tests/rep-views.test.mjs does and
// never printed.
//
//   npm test                 (TEST_BASE_URL defaults to http://localhost:3000)

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { before, describe, test } from "node:test";
import { encode } from "@auth/core/jwt";

const ROOT = path.resolve(import.meta.dirname, "..");
const BASE = (process.env.TEST_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const SECURE = BASE.startsWith("https://");
const COOKIE = SECURE ? "__Secure-authjs.session-token" : "authjs.session-token";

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
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const users = readJson("config/users.json");
const adminEmail = (users.admins ?? users.allowedEmails ?? [])[0];
assert.ok(adminEmail, "config/users.json lists no admin");
const rep = readJson("config/sales-reps.json").reps.find((r) => r.signInEmail && (!r.startDate || today >= r.startDate) && (!r.endDate || today <= r.endDate));

const cookieFor = (email) => encode({ token: { name: "cmo test", email, sub: "test" }, secret, salt: COOKIE, maxAge: 1800 });

async function call(pathname, { cookie, method = "GET", json, form } = {}) {
  const headers = {};
  if (cookie) headers.cookie = `${COOKIE}=${cookie}`;
  let body;
  if (json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(json);
  } else if (form) {
    body = new URLSearchParams(form);
  }
  const res = await fetch(BASE + pathname, { method, headers, body, redirect: "manual" });
  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString("latin1");
  let parsed = null;
  try {
    parsed = JSON.parse(buf.toString("utf8"));
  } catch {}
  return { status: res.status, type: res.headers.get("content-type") ?? "", text, json: parsed, bytes: buf };
}

let admin;
let repCookie;
before(async () => {
  admin = await cookieFor(adminEmail);
  repCookie = rep ? await cookieFor(rep.signInEmail) : null;
});

const ANSWER = "## What is working\n\n- **Meme Video** is the cheapest submission at **$170** on 9 subs.\n\n| Account | Spend | Won |\n|---|---|---|\n| Cyber Careers | $3,688 | 6 |\n\n## What I'd do this week\n\n1. Raise Meme Video to $80/day.\n\n## Questions for you\n\nQ: What is the budget ceiling per month?";

describe("Ask AI · CMO mode: who may use it", () => {
  test("an admin gets the page with the four prompts and the chat; no Opportunity Value on it", async () => {
    const r = await call("/ask-ai?range=this_month", { cookie: admin });
    assert.equal(r.status, 200, `/ask-ai answered ${r.status}`);
    assert.ok(r.text.includes('data-cmo-prompts="5"'), "the five built-in prompts are missing");
    assert.ok(r.text.includes("data-cmo-chat"), "the chat is missing");
    assert.ok(!/Opportunity Value/i.test(r.text), "the Ask AI page must not mention Opportunity Value");
  });
  test("a signed-in rep gets 404 for the page and every CMO route", { skip: !rep && "no rep can sign in today" }, async () => {
    assert.equal((await call("/ask-ai", { cookie: repCookie })).status, 404);
    assert.equal((await call("/api/admin/cmo/ask", { cookie: repCookie, method: "POST", json: { dryRun: true } })).status, 404);
    assert.equal((await call("/api/admin/cmo/memory", { cookie: repCookie })).status, 404);
    assert.equal((await call("/api/admin/cmo/memory", { cookie: repCookie, method: "POST", json: { question: "q", answer: "a" } })).status, 404);
    assert.equal((await call("/api/admin/cmo/pdf", { cookie: repCookie, method: "POST", json: { answer: ANSWER } })).status, 404);
  });
  test("a visitor gets 401 on the routes and the login page for /ask-ai", async () => {
    assert.equal((await call("/api/admin/cmo/ask", { method: "POST", json: { dryRun: true } })).status, 401);
    assert.equal((await call("/api/admin/cmo/memory")).status, 401);
    const page = await call("/ask-ai");
    assert.ok([302, 307].includes(page.status), `/ask-ai answered ${page.status} to a visitor`);
  });
});

describe("Ask AI · CMO mode: the prompt on live data", () => {
  for (const range of ["this_month", "last_month", "this_year"]) {
    test(`dry run for ${range}: the live-numbers context stays under the cap; no model call`, async () => {
      const r = await call("/api/admin/cmo/ask", { cookie: admin, method: "POST", json: { dryRun: true, range, messages: [{ role: "user", content: "hello" }] } });
      assert.equal(r.status, 200, `dry run answered ${r.status}: ${r.text.slice(0, 200)}`);
      assert.equal(r.json.ok, true);
      assert.equal(r.json.dryRun, true);
      assert.ok(r.json.context.chars <= r.json.cap, `${range}: context ${r.json.context.chars} chars is over the cap ${r.json.cap}`);
      assert.equal(r.json.context.truncated, false);
      assert.ok(r.json.context.adsListed <= 150, "at most 50 ads per table are listed in full");
      assert.ok(r.json.systemChars > 2000, "the system prompt carries the business context");
      assert.equal(r.json.turns, 3, "live numbers, the acknowledgement, then the user's message");
    });
  }
  test("a real ask needs the chat to end with the user's message", async () => {
    const r = await call("/api/admin/cmo/ask", { cookie: admin, method: "POST", json: { range: "this_month", messages: [] } });
    assert.equal(r.status, 400);
  });
});

describe("Ask AI · CMO memory route", () => {
  test("GET lists the saved entries; POST without both fields is refused (nothing is written)", async () => {
    const g = await call("/api/admin/cmo/memory", { cookie: admin });
    assert.equal(g.status, 200);
    assert.ok(Array.isArray(g.json.entries));
    const before = fs.readFileSync(path.join(ROOT, "config/cmo-context.md"), "utf8");
    for (const body of [{ question: "only a question" }, { answer: "only an answer" }, {}]) {
      const p = await call("/api/admin/cmo/memory", { cookie: admin, method: "POST", json: body });
      assert.equal(p.status, 400, `a save with ${JSON.stringify(body)} answered ${p.status}`);
    }
    if (!SECURE) assert.equal(fs.readFileSync(path.join(ROOT, "config/cmo-context.md"), "utf8"), before, "a refused save must not touch the file");
  });
});

describe("PDF exports render in both themes", () => {
  const isPdf = (r, what) => {
    assert.equal(r.status, 200, `${what} answered ${r.status}: ${r.text.slice(0, 200)}`);
    assert.ok(r.type.startsWith("application/pdf"), `${what} is ${r.type}, not a PDF`);
    assert.ok(r.text.startsWith("%PDF-1.4"), `${what} does not start with a PDF header`);
    assert.ok(!/Opportunity Value/.test(r.text), `${what} must not mention Opportunity Value`);
  };
  const pageFill = (r) => (r.text.match(/([\d.]+ [\d.]+ [\d.]+) rg 0\.00 0\.00 (612|792)\.00 (792|612)\.00 re f/) || [])[1];

  test("the CMO answer PDF: white by default, dark on request, from form fields or JSON", async () => {
    const light = await call("/api/admin/cmo/pdf", { cookie: admin, method: "POST", form: { title: "Weekly review", question: "Give me the weekly review", answer: ANSWER, range: "this_month", theme: "light" } });
    isPdf(light, "CMO PDF (light)");
    const dark = await call("/api/admin/cmo/pdf", { cookie: admin, method: "POST", json: { title: "Weekly review", question: "Give me the weekly review", answer: ANSWER, range: "this_month", theme: "dark" } });
    isPdf(dark, "CMO PDF (dark)");
    const def = await call("/api/admin/cmo/pdf", { cookie: admin, method: "POST", json: { answer: ANSWER } });
    isPdf(def, "CMO PDF (default theme)");
    assert.equal(pageFill(light), "1.000 1.000 1.000", "the light theme's page is white");
    assert.notEqual(pageFill(dark), "1.000 1.000 1.000", "the dark theme's page is not white");
    assert.equal(pageFill(def), pageFill(light), "the CMO PDF defaults to the white print theme");
    assert.ok(light.text.includes("Meme Video") && light.text.includes("What I'd do this week"), "the answer's text is in the PDF");
    assert.ok(light.text.includes("Cyber Careers") && light.text.includes("$3,688"), "the answer's table is in the PDF");
    const empty = await call("/api/admin/cmo/pdf", { cookie: admin, method: "POST", json: { answer: "   " } });
    assert.equal(empty.status, 400);
  });

  test("the Marketing PDF: dark by default, white on request", async () => {
    const dark = await call("/api/admin/marketing/pdf?range=this_month", { cookie: admin });
    const light = await call("/api/admin/marketing/pdf?range=this_month&theme=light", { cookie: admin });
    isPdf(dark, "Marketing PDF (default)");
    isPdf(light, "Marketing PDF (light)");
    assert.equal(pageFill(light), "1.000 1.000 1.000");
    assert.notEqual(pageFill(dark), "1.000 1.000 1.000");
    assert.notEqual(dark.text, light.text);
  });

  test("the NGT monthly PDF: white by default, dark on request", async () => {
    const now = new Date();
    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const def = await call(`/api/admin/marketing/ngt-pdf?month=${key}`, { cookie: admin });
    const dark = await call(`/api/admin/marketing/ngt-pdf?month=${key}&theme=dark`, { cookie: admin });
    isPdf(def, "NGT PDF (default)");
    isPdf(dark, "NGT PDF (dark)");
    assert.equal(pageFill(def), "1.000 1.000 1.000", "the NGT monthly PDF defaults to white");
    assert.notEqual(pageFill(dark), "1.000 1.000 1.000");
  });
});
