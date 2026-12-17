"use client";

// The CMO chat (docs/DECISIONS.md #109): the four built-in prompts, a
// free-form box, the answers rendered from Markdown, a "Download as PDF"
// form under every answer (POST to /api/admin/cmo/pdf, drawn on the
// server), and, when the CMO asked questions, an answer box per question
// with "Save answer to CMO memory" (POST /api/admin/cmo/memory, which only
// ever appends to config/cmo-context.md). The chat lives in this tab only;
// a reload starts fresh. Nothing here can change Meta or GHL.

import { useState } from "react";
import type { CmoPrompt } from "@/lib/cmo/context";
import { inlineSpans, parseMarkdown, type Block } from "@/lib/cmo/markdown";

interface Turn {
  role: "user" | "assistant";
  content: string;
  /** For an assistant turn: the prompt label or the question it answers (the PDF title). */
  title?: string;
  questions?: string[];
  model?: string;
  error?: string;
  meta?: { chars: number; adsListed: number; adsSummarised: number; truncated: boolean; durationMs: number };
  /** Tokens the API reported and the estimated cost (config/assistant.json pricingPerMillion). */
  usage?: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costUsd: number | null };
}

interface QaEntry {
  question: string;
  answer: string;
  when: string;
}

function Inline({ text }: { text: string }) {
  return (
    <>
      {inlineSpans(text).map((s, i) =>
        s.bold ? (
          <strong key={i}>{s.text}</strong>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "heading":
            return b.level <= 2 ? (
              <h3 key={i} className="cmo-h2">
                <Inline text={b.text} />
              </h3>
            ) : (
              <h4 key={i} className="cmo-h3">
                <Inline text={b.text} />
              </h4>
            );
          case "para":
            return (
              <p key={i}>
                <Inline text={b.text} />
              </p>
            );
          case "bullets":
            return (
              <ul key={i}>
                {b.items.map((it, j) => (
                  <li key={j}>
                    <Inline text={it} />
                  </li>
                ))}
              </ul>
            );
          case "numbered":
            return (
              <ol key={i}>
                {b.items.map((it, j) => (
                  <li key={j}>
                    <Inline text={it} />
                  </li>
                ))}
              </ol>
            );
          case "rule":
            return <hr key={i} />;
          case "table":
            return (
              <div key={i} className="scroll">
                <table className="rep-table cmo-table">
                  <thead>
                    <tr>
                      {b.head.map((h, j) => (
                        <th key={j} className={j === 0 ? "" : "num"}>
                          <Inline text={h} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>
                        {b.head.map((_, k) => (
                          <td key={k} className={k === 0 ? "rep-name" : "num"}>
                            <Inline text={r[k] ?? ""} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </>
  );
}

function QuestionBox({ question, onSaved }: { question: string; onSaved: (e: QaEntry[]) => void }) {
  const [answer, setAnswer] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [msg, setMsg] = useState<string | null>(null);
  async function save() {
    setState("saving");
    setMsg(null);
    try {
      const res = await fetch("/api/admin/cmo/memory", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, answer }) });
      const body = (await res.json()) as { ok?: boolean; error?: string; entries?: QaEntry[] };
      if (!res.ok || !body.ok) {
        setState("error");
        setMsg(body.error ?? `Save failed (${res.status}).`);
        return;
      }
      setState("saved");
      setMsg("Saved to config/cmo-context.md. The CMO will see it from the next question on.");
      if (body.entries) onSaved(body.entries);
    } catch (e) {
      setState("error");
      setMsg(`Save failed: ${(e as Error).message}`);
    }
  }
  return (
    <div className="cmo-question" data-cmo-question>
      <div className="cmo-question-text">
        <span className="pill pill-info">Q</span> {question}
      </div>
      {state === "saved" ? (
        <p className="note cmo-saved">{msg}</p>
      ) : (
        <>
          <textarea className="cmo-textarea cmo-textarea-sm" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your answer (saved to the CMO's memory for every future question)" rows={2} disabled={state === "saving"} />
          <div className="cmo-row">
            <button type="button" className="btn btn-secondary" onClick={save} disabled={state === "saving" || !answer.trim()}>
              {state === "saving" ? "Saving…" : "Save answer to CMO memory"}
            </button>
            {msg ? <span className="refresh-msg">{msg}</span> : null}
          </div>
        </>
      )}
    </div>
  );
}

export default function CmoChat({ rangeKey, from, to, rangeLabel, prompts, model, keySet, cap, savedQa }: { rangeKey: string; from?: string; to?: string; rangeLabel: string; prompts: CmoPrompt[]; model: string; keySet: boolean; cap: number; savedQa: QaEntry[] }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [entries, setEntries] = useState<QaEntry[]>(savedQa);
  const [showMemory, setShowMemory] = useState(false);

  async function ask(text: string, title: string) {
    const content = text.trim();
    if (!content || busy) return;
    const next: Turn[] = [...turns, { role: "user", content, title }];
    setTurns(next);
    setDraft("");
    setBusy(title);
    try {
      const res = await fetch("/api/admin/cmo/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next.map((t) => ({ role: t.role, content: t.content })), range: rangeKey, from, to }),
      });
      const body = (await res.json()) as { ok?: boolean; reply?: string; questions?: string[]; model?: string; error?: string; context?: { chars: number; adsListed: number; adsSummarised: number; truncated: boolean }; durationMs?: number; usage?: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costUsd: number | null } };
      if (!res.ok || !body.ok) {
        setTurns([...next, { role: "assistant", content: "", title, error: body.error ?? `The CMO did not answer (${res.status}).` }]);
        return;
      }
      setTurns([...next, { role: "assistant", content: body.reply ?? "", title, questions: body.questions ?? [], model: body.model, usage: body.usage, meta: body.context ? { ...body.context, durationMs: body.durationMs ?? 0 } : undefined }]);
    } catch (e) {
      setTurns([...next, { role: "assistant", content: "", title, error: `The CMO did not answer: ${(e as Error).message}` }]);
    } finally {
      setBusy(null);
    }
  }

  const lastUserTitle = (i: number): string => {
    for (let j = i - 1; j >= 0; j -= 1) if (turns[j].role === "user") return turns[j].title ?? "CMO answer";
    return "CMO answer";
  };
  const lastUserContent = (i: number): string => {
    for (let j = i - 1; j >= 0; j -= 1) if (turns[j].role === "user") return turns[j].content;
    return "";
  };

  return (
    <div className="cmo" data-cmo-chat data-cmo-range={rangeKey}>
      <div className="cmo-prompts" data-cmo-prompts={prompts.length}>
        {prompts.map((p) => (
          <button key={p.key} type="button" className="btn btn-secondary cmo-prompt" onClick={() => ask(p.prompt, p.label)} disabled={!keySet || busy !== null} title={p.prompt}>
            {p.label}
          </button>
        ))}
        <button type="button" className="btn btn-secondary cmo-prompt cmo-prompt-memory" onClick={() => setShowMemory((v) => !v)}>
          {showMemory ? "Hide memory" : `CMO memory (${entries.length})`}
        </button>
        {turns.length ? (
          <button type="button" className="btn btn-secondary cmo-prompt" onClick={() => setTurns([])} disabled={busy !== null}>
            New chat
          </button>
        ) : null}
      </div>
      {showMemory ? (
        <div className="cmo-memory" data-cmo-memory>
          <p className="note">
            Answers you saved for the CMO, from the Business Q&amp;A section of config/cmo-context.md. Edit the file to change the business background; saving here only ever appends.
          </p>
          {entries.length === 0 ? (
            <p className="note">Nothing saved yet. When the CMO asks you a question, answer it under the reply and save it.</p>
          ) : (
            <ul className="cmo-memory-list">
              {entries.map((e, i) => (
                <li key={i}>
                  <b>Q ({e.when}):</b> {e.question}
                  <br />
                  <b>A:</b> {e.answer}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <div className="cmo-thread" data-cmo-turns={turns.length}>
        {turns.length === 0 ? (
          <div className="cmo-empty">
            <p>
              Pick a built-in prompt or ask anything about the ads, the funnel or the funder for <b>{rangeLabel}</b>. The CMO reads the account cards, the active ads, the enrollments by ad, the Army vs Veteran split, the NGT section, the By ad table and the reps&apos; submissions → won → lost for that range, plus the business background in config/cmo-context.md.
            </p>
            <p className="note">Recommend-only: it has no tools and cannot change anything in Meta or Go High Level. Change the date range above to point it at another period.</p>
          </div>
        ) : null}
        {turns.map((t, i) =>
          t.role === "user" ? (
            <div key={i} className="cmo-turn cmo-user" data-cmo-user>
              <div className="cmo-who">You{t.title && t.title !== "Question" ? ` · ${t.title}` : ""}</div>
              <div className="cmo-bubble">{t.content}</div>
            </div>
          ) : (
            <div key={i} className="cmo-turn cmo-assistant" data-cmo-assistant>
              <div className="cmo-who">
                CMO{t.model ? ` · ${t.model}` : ""}
                {t.meta ? ` · saw ${t.meta.adsListed} ads in full${t.meta.adsSummarised ? ` and ${t.meta.adsSummarised} summarised` : ""} · ${Math.round(t.meta.durationMs / 1000)}s` : ""}
                {t.usage ? ` · ${t.usage.inputTokens.toLocaleString("en-US")} in / ${t.usage.outputTokens.toLocaleString("en-US")} out tokens${t.usage.costUsd === null ? "" : ` · ≈ $${t.usage.costUsd.toFixed(2)}`}` : ""}
              </div>
              {t.error ? (
                <div className="callout callout-bad">
                  <b>No answer.</b> {t.error}
                </div>
              ) : (
                <>
                  <div className="cmo-bubble cmo-answer">
                    <Blocks blocks={parseMarkdown(t.content)} />
                  </div>
                  {t.questions && t.questions.length ? (
                    <div className="cmo-questions">
                      <div className="cmo-questions-head">The CMO needs these answered. Save what you know; it is remembered for every future question.</div>
                      {t.questions.map((q, j) => (
                        <QuestionBox key={`${i}-${j}`} question={q} onSaved={setEntries} />
                      ))}
                    </div>
                  ) : null}
                  <form method="post" action="/api/admin/cmo/pdf" target="_blank" className="cmo-row cmo-pdf" data-cmo-pdf>
                    <input type="hidden" name="title" value={lastUserTitle(i)} />
                    <input type="hidden" name="question" value={lastUserContent(i)} />
                    <input type="hidden" name="answer" value={t.content} />
                    <input type="hidden" name="range" value={rangeKey} />
                    {from ? <input type="hidden" name="from" value={from} /> : null}
                    {to ? <input type="hidden" name="to" value={to} /> : null}
                    <input type="hidden" name="model" value={t.model ?? model} />
                    <select name="theme" defaultValue="light" className="mkt-select" aria-label="PDF colours">
                      <option value="light">White (print)</option>
                      <option value="dark">Dark (screen)</option>
                    </select>
                    <button type="submit" className="btn btn-secondary">
                      Download as PDF
                    </button>
                  </form>
                </>
              )}
            </div>
          ),
        )}
        {busy ? (
          <div className="cmo-turn cmo-assistant">
            <div className="cmo-who">CMO</div>
            <div className="cmo-bubble cmo-thinking">Reading the numbers for {rangeLabel} and writing… usually 20 to 60 seconds.</div>
          </div>
        ) : null}
      </div>

      <form
        className="cmo-compose"
        onSubmit={(e) => {
          e.preventDefault();
          ask(draft, "Question");
        }}
      >
        <textarea className="cmo-textarea" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={keySet ? "Ask the CMO anything about the ads, the funnel or the funder…" : "ANTHROPIC_API_KEY is not set; the CMO cannot answer."} rows={3} disabled={!keySet || busy !== null} data-cmo-draft />
        <div className="cmo-row">
          <button type="submit" className="btn" disabled={!keySet || busy !== null || !draft.trim()}>
            {busy ? "Thinking…" : "Ask the CMO"}
          </button>
          <span className="note">
            Live numbers are capped at {Math.round(cap / 1000)}k characters; beyond the top 50 ads the rest are summarised.
          </span>
        </div>
      </form>
    </div>
  );
}
