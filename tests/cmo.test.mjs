// CMO mode, the pure parts (docs/DECISIONS.md #109): the live-numbers
// context stays under the cap with 500 ads (the rest summarised, nothing
// lost), a saved answer only ever APPENDS to the context file, the
// questions-for-the-admin parser, the Markdown reader and the chat trimmer.
// No server, no database: the modules are imported directly (Node strips
// the types). tests/cmo-routes.test.mjs covers the routes against a running
// server.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const ctx = await import(pathToFileURL(path.join(ROOT, "src/lib/cmo/context.ts")).href);
const md = await import(pathToFileURL(path.join(ROOT, "src/lib/cmo/markdown.ts")).href);

const side = (spend, leads, subs, won) => ({ spend, leads, submissions: subs, won, lost: 0, revenue: won * 1500, cpl: leads ? spend / leads : null, cps: subs ? spend / subs : null, cpw: won ? spend / won : null, roas: spend ? (won * 1500) / spend : null });

/** A realistic input with `nAds` ads in every table (long names, as Meta sends them). */
function input(nAds) {
  const ad = (i) => ({
    ad: `Veterans: Learn if You Qualify for Cyber Training · creative ${i} · video 9:16 · Dec ${(i % 28) + 1}`,
    adset: `Veteran Targeted - Vet/Army/Navy - Broad - ${i % 7}`,
    campaign: `New Leads Campaign - Static ${i % 5}`,
    account: ["Cyber Careers Network page", "Veteran Careers Network page", "Mission Cyber page"][i % 3],
    status: "ACTIVE",
    budget: "$40/day",
    daysRunning: 10 + (i % 90),
    spend: 123.456789 + i,
    metaLeads: i % 9,
    leads: i % 11,
    army: i % 3,
    veteran: i % 5,
    unknown: i % 2,
    submissions: i % 4,
    won: i % 6 === 0 ? 1 : 0,
    cps: i % 4 ? (123.456789 + i) / (i % 4) : null,
    cpw: i % 6 === 0 ? 123.456789 + i : null,
    revenue: i % 6 === 0 ? 1500 : 0,
    roas: i % 6 === 0 ? 1500 / (123.456789 + i) : null,
    best: i < 3 ? i + 1 : null,
    flagged: i % 50 === 0 ? "No submission on $500 of spend; the account's average cost per submission is $200 (flag at $400)." : null,
  });
  const ads = Array.from({ length: nAds }, (_, i) => ad(i));
  const card = (label) => ({ account: label, adsWithSpend: 10, army: side(1000, 50, 5, 2), veteran: side(3000, 200, 20, 8), unattributed: side(500, 10, 1, 0), total: side(4500, 260, 26, 10), priorTotal: side(4000, 250, 20, 8) });
  return {
    generatedAt: "Dec 16, 2026, 6:00 PM",
    range: { key: "this_month", label: "This Month", text: "Dec 1 – Dec 16, 2026", priorText: "Nov 1 – Nov 16, 2026" },
    metaAsOf: "Dec 16, 2026, 5:49 PM",
    ghlAsOf: "Dec 16, 2026, 5:46 PM",
    value: { army: 1160, veteran: 1500 },
    funder: { name: "NGT", since: "2026-07-20", covers: "all ad accounts", earnsFrom: ["veteran"] },
    cards: [card("Cyber Careers Network page"), card("Veteran Careers Network page"), card("Mission Cyber page"), card("All accounts")],
    outsideTheCards: { leads: 581, submissions: 23, won: 8, lost: 82, note: "no Meta id" },
    leadTypesInRange: { army: 551, veteran: 328, unknown: 21, taggedBoth: 6 },
    ads,
    activeAds: ads,
    accountAvgCps: [{ account: "Cyber Careers Network page", avgCps: 307, spend: 3688, submissions: 12 }],
    enrollmentsByAd: ads.filter((a) => a.won > 0),
    unknownTypeWons: [{ name: "Jane Doe", wonAt: "2026-12-10T15:00:00Z", pipeline: "Army CA Pipeline", tags: ["vcn26"], ad: null, owner: "Rep 1" }],
    cohort: { maturing: true, maturingDays: 45, newAdDays: 30, trailingWindow: "Sep 18 – Dec 17, 2026", totals: { leads: 300, submissions: 20, won: 5 }, rows: [] },
    fatigue: { windowDays: 7, window: "Dec 10 – Dec 16, 2026", priorWindow: "Dec 3 – Dec 9, 2026", rows: [] },
    economics: { repCommissionPerWon: 250, vcnPerWon: { army: 1160, veteran: 1500 }, funderEarnsPerVeteranWon: 9942 },
    attribution: { completeFrom: "2026-12-16", note: "Per-ad attribution complete from Dec 16, 2026; earlier leads arrived via Zapier or manual upload without ad IDs.", typeRule: "pipeline first" },
    targets: { set: { cps: null, cpwVeteran: null, cpwArmy: null, updatedAt: null }, inForce: { window: "Sep 18 – Dec 17, 2026", factor: 1.5, cps: { value: 460, source: "provisional", text: "$460 provisional (median × factor, 9 ads)", capped: false, cap: null, adsBehindIt: 9 }, cpwVeteran: { value: 1250, source: "provisional", text: "$1,250 provisional, capped", capped: true, cap: 1250, adsBehindIt: 4 }, cpwArmy: { value: 910, source: "provisional", text: "$910 provisional, capped", capped: true, cap: 910, adsBehindIt: 3 }, caps: { veteran: 1250, army: 910 } } },
    ngt: { totalSpendFunded: 71410.31, veteranShare: 0.62, veteran: side(44006, 3554, 230, 67), notEarningSpend: 27404, earnsPerVeteranWon: 9942, earnings: 666114, earningsRoas: 9.33, months: Array.from({ length: 6 }, (_, i) => ({ month: `Month ${i}`, partial: i === 5, spend: 10000 + i, veteranSpend: 6000 + i, veteranLeads: 500, veteranSubmissions: 30, veteranWon: 10, costPerVeteranWon: 600, notEarning: 4000 })) },
    reps: Array.from({ length: 8 }, (_, i) => ({ rep: `Rep ${i}`, role: "full-time", submissions: i, won: 1, lost: 2, weeklyGoal: 5, monthlyQuota: 20 })),
    funnelDefinitions: { leads: "contacts created in the range", won: "first won per opportunity" },
  };
}

describe("CMO context builder: under the cap with 500 ads, the rest summarised", () => {
  test("500 ads in every table fit the cap with the top 50 of each listed and the rest summed", () => {
    const inp = input(500);
    const b = ctx.buildCmoContext(inp);
    assert.ok(b.chars <= ctx.CMO_CONTEXT_CAP, `context is ${b.chars} chars, cap ${ctx.CMO_CONTEXT_CAP}`);
    assert.equal(b.chars, b.json.length);
    assert.equal(b.truncated, false);
    assert.equal(b.adLimit, 50);
    const enr = inp.enrollmentsByAd.length;
    assert.equal(b.adsListed, 50 + 50 + Math.min(50, enr));
    assert.equal(b.adsSummarised, 500 + 500 + enr - b.adsListed);
    const j = JSON.parse(b.json);
    assert.equal(j.adsInRange.rows.length, 50);
    assert.equal(j.adsInRange.of, 500);
    assert.equal(j.adsInRange.rest.ads, 450);
    const restSpend = inp.ads.slice(50).reduce((s, a) => s + a.spend, 0);
    assert.ok(Math.abs(j.adsInRange.rest.spend - restSpend) < 0.01, "the summarised spend must equal the sum of the ads not listed");
    assert.equal(j.adsInRange.rest.won, inp.ads.slice(50).reduce((s, a) => s + a.won, 0));
    assert.equal(j.activeAds.rows.length, 50);
    assert.equal(j.accountCards.length, 4);
    assert.equal(j.accountCards[3].total.spend, 4500);
    assert.equal(j.ngt.months.length, 6);
    assert.equal(j.ngt.earnings, 666114, "the funder's return is in the context");
    assert.equal(j.targets.inForce.cps.source, "provisional", "the thresholds in force are in the context");
    assert.equal(j.targets.inForce.cpwVeteran.capped, true, "the capped cost-per-won threshold is in the context");
    assert.equal(j.economics.funderEarnsPerVeteranWon, 9942);
    assert.equal(j.unknownTypeWons.length, 1);
    assert.equal(j.cohort.of, 0);
    assert.equal(j.fatigue.of, 0);
    assert.equal(j.reps.length, 8);
    assert.equal(j.adsInRange.rows[0].spend, 123.46, "money is rounded to cents in the context");
  });

  test("a small cap steps the ad limit down (50 → 25 → 10 → 0) until the context fits", () => {
    const inp = input(500);
    const full = ctx.buildCmoContext(inp).chars;
    const b = ctx.buildCmoContext(inp, Math.floor(full * 0.6));
    assert.ok(b.adLimit < 50, `expected a smaller ad limit, got ${b.adLimit}`);
    assert.ok(b.chars <= Math.floor(full * 0.6));
    assert.equal(b.truncated, false);
    const tiny = ctx.buildCmoContext(inp, 2000);
    assert.equal(tiny.adLimit, 0);
    assert.equal(tiny.truncated, true, "when even zero ad rows do not fit, the context is cut at the cap and says so");
    assert.equal(tiny.chars, 2000);
    assert.ok(tiny.json.endsWith('"...TRUNCATED_AT_CAP"}'));
  });

  test("few ads: everything listed, no summary row", () => {
    const b = ctx.buildCmoContext(input(7));
    const j = JSON.parse(b.json);
    assert.equal(j.adsInRange.rows.length, 7);
    assert.equal(j.adsInRange.rest, null);
    assert.equal(b.adsSummarised, 0);
  });
});

describe("CMO memory: a saved answer appends and never overwrites", () => {
  const seed = "# CMO context\n\nBackground here.\n\n## Business Q&A\n\nAnswers the admin saved.\n";

  test("the appended text is only the new entry; the existing text is untouched and comes first", () => {
    const add = ctx.qaAppendText(seed, "What is the monthly budget ceiling?", "About $25,000 across the three accounts.", "2026-12-16");
    assert.ok(!add.includes("Background here"), "the text to append must not repeat the existing file");
    assert.ok(add.includes("**Q (2026-12-16):** What is the monthly budget ceiling?"));
    assert.ok(add.includes("**A:** About $25,000 across the three accounts."));
    const after = seed + add;
    assert.ok(after.startsWith(seed), "the file after the append starts with exactly what was there");
    const twice = after + ctx.qaAppendText(after, "Did the offer change?", "No.", "2026-12-17");
    assert.ok(twice.startsWith(after));
    assert.equal((twice.match(/\*\*Q \(/g) || []).length, 2);
    assert.equal((twice.match(/## Business Q&A/g) || []).length, 1, "the heading is not repeated when it exists");
  });

  test("a file with no Business Q&A heading gets the heading before the first entry", () => {
    const add = ctx.qaAppendText("# CMO context\n\nBackground only", "Q?", "A.", "2026-12-16");
    assert.ok(add.startsWith("\n\n## Business Q&A\n\n- **Q (2026-12-16):** Q?"), JSON.stringify(add));
  });

  test("on disk: fs.appendFileSync with that text (what the route does) keeps every byte that was there", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmo-qa-"));
    const file = path.join(dir, "cmo-context.md");
    fs.writeFileSync(file, seed, "utf8");
    for (let i = 0; i < 3; i += 1) {
      const existing = fs.readFileSync(file, "utf8");
      fs.appendFileSync(file, ctx.qaAppendText(existing, `Question ${i}`, `Answer ${i}\nsecond line`, "2026-12-16"), "utf8");
      const now = fs.readFileSync(file, "utf8");
      assert.ok(now.startsWith(existing), `append ${i} changed what was there`);
      assert.ok(now.length > existing.length);
    }
    const final = fs.readFileSync(file, "utf8");
    assert.ok(final.startsWith(seed));
    assert.equal((final.match(/\*\*Q \(/g) || []).length, 3);
    assert.ok(final.includes("**A:** Answer 2\n  second line"), "multi-line answers keep their lines, indented under the entry");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test("multi-line and padded questions are collapsed to one line", () => {
    assert.ok(ctx.formatQaEntry("  What\n  about   this? ", "Yes.", "2026-12-16").startsWith("- **Q (2026-12-16):** What about this?\n  **A:** Yes.\n"));
  });
});

describe("CMO questions for the admin", () => {
  test("up to three Q: lines under the heading, in any list form", () => {
    const text = "## Review\n\nSpend is up.\n\n## Questions for you\n\nQ: What is the budget ceiling?\n- Q: Did the offer change?\n1. **Q:** Any new creatives coming?\nQ: A fourth one that must be dropped\n\n## What I'd do this week\n\nQ: not a question for you here";
    assert.deepEqual(ctx.extractQuestions(text), ["What is the budget ceiling?", "Did the offer change?", "Any new creatives coming?"]);
  });
  test("no heading, no questions", () => {
    assert.deepEqual(ctx.extractQuestions("Q: this is not under the heading"), []);
  });
});

describe("CMO Markdown reader", () => {
  test("headings, paragraphs, bullets, numbered items, tables, rules and bold runs", () => {
    const blocks = md.parseMarkdown("## What is working\n\nSpend **$8,863** on 12 won.\nSecond sentence.\n\n- **Meme Video** at $170\n- Story Video\n  continued line\n\n1. Raise it\n2) Pause it\n\n| Account | Spend |\n|---|---:|\n| Cyber | $3,688 |\n\n---\n\n## Questions for you\nQ: One?\nQ: Two?");
    assert.deepEqual(
      blocks.map((b) => b.kind),
      ["heading", "para", "bullets", "numbered", "table", "rule", "heading", "para", "para"],
    );
    assert.equal(blocks[1].text, "Spend **$8,863** on 12 won. Second sentence.");
    assert.deepEqual(blocks[2].items, ["**Meme Video** at $170", "Story Video continued line"]);
    assert.deepEqual(blocks[3].items, ["Raise it", "Pause it"]);
    assert.deepEqual(blocks[4].head, ["Account", "Spend"]);
    assert.deepEqual(blocks[4].rows, [["Cyber", "$3,688"]]);
    assert.equal(blocks[7].text, "Q: One?");
    assert.equal(blocks[8].text, "Q: Two?");
    assert.deepEqual(md.inlineSpans("Spend **$8,863** on 12 won."), [
      { text: "Spend ", bold: false },
      { text: "$8,863", bold: true },
      { text: " on 12 won.", bold: false },
    ]);
    assert.equal(md.plainText("**Meme Video** at `$170` and *more*"), "Meme Video at $170 and more");
  });
});

describe("CMO chat trimming and system prompt", () => {
  test("the newest turns are kept within the budget, oldest dropped first, never empty", () => {
    const turns = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `turn ${i} ${"x".repeat(100)}` }));
    const kept = ctx.trimHistory(turns, 350);
    assert.equal(kept.length, 3);
    assert.equal(kept[kept.length - 1].content.slice(0, 6), "turn 9");
    assert.equal(ctx.trimHistory(turns, 10).length, 1, "the newest turn is always kept");
  });
  test("the system prompt carries the business context, the figures and the recommend-only rule", () => {
    const s = ctx.cmoSystemPrompt("## Background\nVCN sells cyber training.", '{"enrollmentValue":{"veteran":1500}}');
    assert.ok(s.includes("VCN sells cyber training."));
    assert.ok(s.includes('"veteran":1500'));
    assert.ok(/RECOMMEND-ONLY/.test(s) && /I'd recommend/.test(s));
    assert.ok(s.includes("## Questions for you"));
    assert.equal(ctx.CMO_PROMPTS.length, 5);
    assert.deepEqual(
      ctx.CMO_PROMPTS.map((p) => p.label),
      ["Audit the dashboard", "Weekly review", "How to scale", "Propose targets", "NGT summary"],
    );
    const scale = ctx.CMO_PROMPTS.find((p) => p.key === "scale").prompt;
    assert.ok(/tracking gap/i.test(scale) && /confidence/i.test(scale) && /steps/i.test(scale), "How to scale must require holding tracking gaps, stating confidence and sizing increases in steps");
    assert.ok(/Settings › Marketing targets/.test(ctx.CMO_PROMPTS.find((p) => p.key === "targets").prompt), "Propose targets must send the admin to Settings");
    assert.ok(/confidence/i.test(s) && /tracking ?gap/i.test(s) && /provisional/i.test(s), "the system prompt carries the confidence, tracking-gap and provisional-threshold rules");
  });
});

describe("CMO event-stream reader", () => {
  test("joins the text deltas, keeps the model and the stop reason, and surfaces an error event", async () => {
    const ask = await import(pathToFileURL(path.join(ROOT, "src/lib/cmo/stream.ts")).href);
    const events = [
      'event: message_start\ndata: {"type":"message_start","message":{"model":"claude-test","content":[],"usage":{"input_tokens":24000,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"output_tokens":1}}}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"## Answer\\n\\nSpend "}}\n\n',
      'event: ping\ndata: {"type":"ping"}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"$12,603."}}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_details":null},"usage":{"output_tokens":900}}\n\n',
      "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n",
    ];
    const res = new Response(new ReadableStream({ start(c) { for (const e of events) c.enqueue(new TextEncoder().encode(e)); c.close(); } }));
    const out = await ask.readMessageStream(res);
    assert.equal(out.text, "## Answer\n\nSpend $12,603.");
    assert.equal(out.model, "claude-test");
    assert.equal(out.stopReason, "end_turn");
    assert.deepEqual(out.blockTypes, ["thinking", "text"]);
    assert.equal(out.error, null);
    assert.deepEqual(out.usage, { inputTokens: 24000, outputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0 }, "usage from message_start (input) and the last message_delta (output)");
    const bad = new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n')); c.close(); } }));
    const e = await ask.readMessageStream(bad);
    assert.equal(e.error, "overloaded_error: Overloaded");
    assert.equal(e.text, "");
  });
});

describe("newer-model check (decision #113): model ids compared inside one family", () => {
  test("parses family and version; a date suffix is not a version; non-Claude ids are null", async () => {
    const mv = await import(pathToFileURL(path.join(ROOT, "src/lib/modelVersions.ts")).href);
    assert.deepEqual(mv.parseModelId("claude-fable-5-2"), { family: "fable", version: [5, 2] });
    assert.deepEqual(mv.parseModelId("claude-fable-5"), { family: "fable", version: [5] });
    assert.deepEqual(mv.parseModelId("claude-sonnet-5-5-20261001"), { family: "sonnet", version: [5, 5] });
    assert.deepEqual(mv.parseModelId("claude-opus-4-8"), { family: "opus", version: [4, 8] });
    assert.equal(mv.parseModelId("gpt-5"), null);
    assert.equal(mv.compareVersions([5], [5, 0]), 0, "5 equals 5-0");
    assert.ok(mv.compareVersions([5, 2], [5, 10]) < 0, "5-2 sorts before 5-10 numerically, not as text");
  });
  test("recommends only a newer active model in the same family; nothing when the configured one is newest", async () => {
    const mv = await import(pathToFileURL(path.join(ROOT, "src/lib/modelVersions.ts")).href);
    const listed = [
      { id: "claude-fable-5-1", lifecycle: "active" },
      { id: "claude-fable-5-2", lifecycle: "active" },
      { id: "claude-fable-5-3", lifecycle: "active" },
      { id: "claude-fable-6", lifecycle: "deprecated" },
      { id: "claude-opus-7", lifecycle: "active" },
      { id: "claude-mythos-5-2", lifecycle: "active" },
    ];
    assert.equal(mv.newerInFamily("claude-fable-5-2", listed), "claude-fable-5-3", "the newest active fable, not opus or mythos, not the deprecated 6");
    assert.equal(mv.newerInFamily("claude-fable-5-1", listed), "claude-fable-5-3", "the newest, not the next");
    assert.equal(mv.newerInFamily("claude-fable-5-3", listed), null, "configured is the newest");
    assert.equal(mv.newerInFamily("claude-fable-5-2", [{ id: "claude-fable-5-2" }, { id: "claude-fable-5-2-20261201" }]), null, "a dated alias of the same version is not newer");
    assert.equal(mv.newerInFamily("claude-fable-5-2", [{ id: "claude-fable-5-3" }]), "claude-fable-5-3", "no lifecycle field means active");
    assert.equal(mv.newerInFamily("not-a-model", listed), null);
    assert.equal(mv.newerModelNotice("claude-fable-5-2", "claude-fable-5-3"), "Newer model available: claude-fable-5-3 (configured: claude-fable-5-2).");
    assert.equal(mv.newerModelNotice("claude-fable-5-2", null), null);
  });
});

// ---- decision #114: prompt caching blocks and saved chats ------------------------------------------------

const rules = await import(pathToFileURL(path.join(ROOT, "src/lib/cmo/chatRules.ts")).href);

describe("CMO prompt caching (decision #114): stable blocks, small tests trimmed, cached prices", () => {
  test("two builds of the same input are byte-identical and carry no timestamp", () => {
    const a = ctx.buildCmoContext(input(120));
    const b = ctx.buildCmoContext(input(120));
    assert.equal(a.json, b.json);
    assert.ok(!a.json.includes("generatedAt"), "the live block carries no generated-at time");
    assert.ok(!a.json.includes("6:00 PM"), "the live block carries no clock time");
    const sysA = ctx.cmoSystemPrompt("# Context\n\nVCN sells training.", '{"a":1}');
    const sysB = ctx.cmoSystemPrompt("# Context\n\nVCN sells training.", '{"a":1}');
    assert.equal(sysA, sysB);
    const msgsA = ctx.cmoRequestMessages("This Month", a.json, [{ role: "user", content: "hello" }]);
    const msgsB = ctx.cmoRequestMessages("This Month", b.json, [{ role: "user", content: "a different question" }]);
    assert.deepEqual(msgsA[0], msgsB[0], "the live-numbers block is the same whatever the question");
    assert.equal(msgsA[0].content[0].cache_control.type, "ephemeral");
    assert.equal(ctx.cmoSystemBlocks(sysA)[0].cache_control.type, "ephemeral");
    assert.equal(msgsA[1].content, ctx.LIVE_NUMBERS_ACK);
    assert.equal(msgsA[2].content, "hello", "the conversation turns come after the cached blocks, uncached");
    assert.equal(msgsA.filter((m) => Array.isArray(m.content)).length, 1, "only the live-numbers turn is a block list");
  });
  test("same-role runs are merged and a trailing assistant turn gets a Continue.", () => {
    const m = ctx.cmoRequestMessages("This Month", "{}", [
      { role: "user", content: "a" },
      { role: "user", content: "b" },
      { role: "assistant", content: "c" },
    ]);
    assert.equal(m.length, 5);
    assert.equal(m[2].content, "a\n\nb");
    assert.equal(m[4].content, "Continue.");
  });
  test("ad rows under $20 spend with no lead are not listed; their spend stays in the summarised totals", () => {
    const inp = input(30);
    inp.ads = inp.ads.map((a, i) => (i < 5 ? { ...a, spend: 7.5, leads: 0, submissions: 0, won: 0 } : a));
    inp.activeAds = inp.ads;
    inp.enrollmentsByAd = [];
    const built = ctx.buildCmoContext(inp);
    const obj = JSON.parse(built.json);
    assert.equal(obj.adsInRange.listed, 25);
    assert.equal(obj.adsInRange.of, 30);
    assert.equal(obj.adsInRange.smallTestsSummarised, 5);
    assert.ok(obj.adsInRange.rows.every((r) => r.spend >= 20 || r.leads > 0));
    assert.equal(obj.adsInRange.rest.ads, 5);
    assert.equal(obj.adsInRange.rest.spend, 37.5, "the small tests' spend is summed, not dropped");
    assert.match(obj.adsInRange.rest.note, /5 of them small tests under \$20/);
    // a $5 ad WITH a lead is still listed
    const inp2 = input(10);
    inp2.ads = inp2.ads.map((a, i) => (i === 0 ? { ...a, spend: 5, leads: 1 } : a));
    const rows = JSON.parse(ctx.buildCmoContext(inp2).json).adsInRange.rows;
    assert.ok(rows.some((r) => r.spend === 5 && r.leads === 1));
    assert.equal(ctx.isListedAd({ spend: 19.99, leads: 0 }), false);
    assert.equal(ctx.isListedAd({ spend: 20, leads: 0 }), true);
  });
  test("the cost estimate prices cache reads and writes at the model's cache prices", async () => {
    const ask = await import(pathToFileURL(path.join(ROOT, "src/lib/cmo/pricing.ts")).href);
    const pricing = { "claude-fable-5-2": { input: 8, output: 40, cacheWrite: 10, cacheRead: 0.2 } };
    const cost = ask.estimateCostUsd("claude-fable-5-2", { inputTokens: 1000, outputTokens: 1000, cacheReadTokens: 50_000, cacheWriteTokens: 0 }, pricing);
    assert.ok(Math.abs(cost - (1000 * 8 + 1000 * 40 + 50_000 * 0.2) / 1e6) < 1e-9);
    const noCachePrices = ask.estimateCostUsd("claude-fable-5-2", { inputTokens: 0, outputTokens: 0, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000 }, { "claude-fable-5-2": { input: 8, output: 40 } });
    assert.ok(Math.abs(noCachePrices - (0.8 + 10)) < 1e-9, "without cache prices: 0.1x reads, 1.25x writes");
    assert.equal(ask.estimateCostUsd("unknown-model", { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, pricing), null);
  });
});

describe("Saved CMO chats (decision #114): titles and list groups", () => {
  test("the title is the first line of the first question, cut at a word with an ellipsis", () => {
    assert.equal(rules.chatTitle("Which account had the best cost per won this month?"), "Which account had the best cost per won this month?");
    const long = rules.chatTitle("Which of the three ad accounts had the best cost per won this month and should we hold or scale the spend there next week");
    assert.ok(long.length <= rules.CHAT_TITLE_MAX, long);
    assert.ok(long.endsWith("…"));
    assert.ok(!long.endsWith(" …"), "no space before the ellipsis");
    assert.equal(rules.chatTitle("  first line\nsecond line  "), "first line second line");
    assert.equal(rules.chatTitle("   "), "New chat");
    assert.equal(rules.CHATS_KEPT_PER_USER, 200);
  });
  test("groups: the same New York day is Today, this Monday-to-Sunday week is This week, else Older", () => {
    const now = new Date("2026-12-17T20:00:00-05:00"); // Thursday evening, New York
    assert.equal(rules.chatGroup("2026-12-17T01:00:00-05:00", now), "Today");
    assert.equal(rules.chatGroup("2026-12-17T23:30:00-05:00", now), "Today", "later the same day still counts as today");
    assert.equal(rules.chatGroup("2026-12-14T09:00:00-05:00", now), "This week", "Monday of this week");
    assert.equal(rules.chatGroup("2026-12-13T23:59:00-05:00", now), "Older", "Sunday before this week's Monday");
    assert.equal(rules.chatGroup("2026-11-30T12:00:00-05:00", now), "Older");
    assert.equal(rules.chatGroup("not a date", now), "Older");
    assert.equal(rules.weekMondayKey(now), "2026-12-14");
    assert.equal(rules.weekMondayKey(new Date("2026-12-20T23:00:00-05:00")), "2026-12-14", "Sunday belongs to the week that started the Monday before");
    assert.equal(rules.weekMondayKey(new Date("2026-12-21T00:30:00-05:00")), "2026-12-21");
  });
});

// ---- decision #115: the answer stream to the browser ------------------------------------------------------

const nd = await import(pathToFileURL(path.join(ROOT, "src/lib/cmo/ndjson.ts")).href);
const streamMod = await import(pathToFileURL(path.join(ROOT, "src/lib/cmo/stream.ts")).href);

describe("CMO answer stream (decision #115): NDJSON frames and a dropped model stream", () => {
  test("frames round-trip through chunks split at any byte; blank and foreign lines are skipped; the last line flushes", () => {
    const frames = [{ type: "start", chatId: null }, { type: "ping", t: 10 }, { type: "delta", text: "He said \"hi\"\nand left" }, { type: "done", ok: true, reply: "x" }];
    const wire = frames.map((f) => nd.encodeFrame(f)).join("") + "not json\n" + '{"type":"done","ok":false}';
    for (const size of [1, 7, 64, 10_000]) {
      const p = new nd.NdjsonParser();
      const got = [];
      for (let i = 0; i < wire.length; i += size) got.push(...p.feed(wire.slice(i, i + size)));
      got.push(...p.flush());
      assert.deepEqual(got.slice(0, 4), frames, `chunk size ${size}`);
      assert.deepEqual(got[4], { type: "done", ok: false }, "the unterminated last line comes out on flush");
      assert.equal(got.length, 5);
    }
    assert.equal(nd.HEARTBEAT_MS, 10_000);
  });
  test("readMessageStream forwards each text delta and keeps the text when the connection drops mid-answer", async () => {
    const enc = new TextEncoder();
    const ev = (o) => enc.encode(`event: x\ndata: ${JSON.stringify(o)}\n\n`);
    // Pull-based so each chunk is read before the next; an errored stream would discard anything still queued.
    const chunks = [
      ev({ type: "message_start", message: { model: "claude-fable-5-2", usage: { input_tokens: 10, cache_read_input_tokens: 500 } } }),
      ev({ type: "content_block_delta", delta: { type: "text_delta", text: "First part. " } }),
      ev({ type: "content_block_delta", delta: { type: "text_delta", text: "Second part." } }),
    ];
    const body = new ReadableStream({
      pull(c) {
        if (chunks.length) c.enqueue(chunks.shift());
        else c.error(Object.assign(new Error("socket hang up"), { cause: { code: "ECONNRESET" } }));
      },
    });
    const seen = [];
    const out = await streamMod.readMessageStream(new Response(body), (d, total) => seen.push([d, total]));
    assert.deepEqual(seen, [
      ["First part. ", "First part. "],
      ["Second part.", "First part. Second part."],
    ]);
    assert.equal(out.text, "First part. Second part.");
    assert.equal(out.endedEarly, true);
    assert.match(out.error, /ended early after 24 characters: socket hang up \(ECONNRESET\)/);
    assert.equal(out.model, "claude-fable-5-2");
    assert.equal(out.usage.cacheReadTokens, 500);
  });
});
