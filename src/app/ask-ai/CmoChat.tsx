"use client";

// The CMO chat (docs/DECISIONS.md #109, #114): the built-in prompts, a
// free-form box, the answers rendered from Markdown, a "Download as PDF"
// form under every answer (POST to /api/admin/cmo/pdf, drawn on the
// server), and, when the CMO asked questions, an answer box per question
// with "Save answer to CMO memory" (POST /api/admin/cmo/memory, which only
// ever appends to config/cmo-context.md). Every chat is saved on the server
// per admin (/api/admin/cmo/chats) and listed on the left, newest first,
// grouped Today / This week / Older; opening one restores it in full, PDF
// buttons and unanswered question boxes included, and the open chat is
// remembered in this browser so it is still selected after navigating away
// and back. Nothing here can change Meta or GHL.

import { useEffect, useRef, useState } from "react";
import type { CmoPrompt } from "@/lib/cmo/context";
import { inlineSpans, parseMarkdown, type Block } from "@/lib/cmo/markdown";
import { CHAT_GROUPS, chatGroup } from "@/lib/cmo/chatRules";

interface Turn {
  role: "user" | "assistant";
  content: string;
  at?: string;
  /** For an assistant turn: the prompt label or the question it answers (the PDF title). */
  title?: string;
  questions?: string[];
  /** Questions whose answers were already saved to CMO memory from this chat. */
  savedQuestions?: string[];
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

interface ChatSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  turns: number;
  rangeKey: string | null;
}

const LAST_CHAT_KEY = "cmo:lastChat";
const n = (v: number) => v.toLocaleString("en-US");

/** The header line's cost part: uncached and cached input, output, and the estimate. */
function usageLine(u: NonNullable<Turn["usage"]>): string {
  const cached = u.cacheReadTokens + u.cacheWriteTokens;
  const input = cached ? `${n(u.inputTokens)} uncached + ${n(u.cacheReadTokens)} cached${u.cacheWriteTokens ? ` (${n(u.cacheWriteTokens)} written to cache)` : ""} in` : `${n(u.inputTokens)} in`;
  return ` · ${input} / ${n(u.outputTokens)} out tokens${u.costUsd === null ? "" : ` · ≈ $${u.costUsd.toFixed(2)}`}`;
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


function QuestionBox({ question, chatId, saved, onSaved }: { question: string; chatId: string | null; saved: boolean; onSaved: (e: QaEntry[]) => void }) {
  const [answer, setAnswer] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">(saved ? "saved" : "idle");
  const [msg, setMsg] = useState<string | null>(saved ? "Saved to CMO memory from this chat." : null);
  async function save() {
    setState("saving");
    setMsg(null);
    try {
      const res = await fetch("/api/admin/cmo/memory", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, answer, chatId }) });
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
    <div className="cmo-question" data-cmo-question data-cmo-question-saved={state === "saved" ? "1" : "0"}>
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

function ChatList({ chats, activeId, busy, onOpen, onNew, onRename, onDelete }: { chats: ChatSummary[]; activeId: string | null; busy: boolean; onOpen: (id: string) => void; onNew: () => void; onRename: (id: string, title: string) => void; onDelete: (id: string) => void }) {
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const now = new Date();
  const groups = CHAT_GROUPS.map((g) => ({ g, items: chats.filter((c) => chatGroup(c.updatedAt, now) === g) })).filter((x) => x.items.length > 0);
  const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <aside className="cmo-chats" data-cmo-chats={chats.length} data-cmo-active={activeId ?? ""} aria-label="Saved chats">
      <div className="cmo-chats-head">
        <b>Chats</b>
        <button type="button" className="btn btn-secondary" onClick={onNew} disabled={busy} data-cmo-new>
          New chat
        </button>
      </div>
      {chats.length === 0 ? <div className="cmo-chats-empty">No saved chats yet. Your first question starts one.</div> : null}
      {groups.map(({ g, items }) => (
        <div key={g} data-cmo-group={g}>
          <div className="cmo-chats-group">{g}</div>
          {items.map((c) => (
            <div key={c.id} className={`cmo-chat-item${c.id === activeId ? " active" : ""}`} data-cmo-chat-id={c.id}>
              {editing?.id === c.id ? (
                <form
                  className="cmo-chat-item"
                  style={{ flex: 1, padding: 0 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (editing.title.trim()) onRename(c.id, editing.title.trim());
                    setEditing(null);
                  }}
                >
                  <input className="cmo-chat-rename" value={editing.title} onChange={(e) => setEditing({ id: c.id, title: e.target.value })} autoFocus aria-label="Chat title" onBlur={() => setEditing(null)} onKeyDown={(e) => e.key === "Escape" && setEditing(null)} />
                  <button type="submit" className="cmo-chat-tool" title="Save title" onMouseDown={(e) => e.preventDefault()}>
                    ✓
                  </button>
                </form>
              ) : (
                <>
                  <button type="button" className="cmo-chat-open" onClick={() => onOpen(c.id)} disabled={busy} title={c.title}>
                    {c.title}
                    <small>
                      {when(c.updatedAt)} · {c.turns} turn{c.turns === 1 ? "" : "s"}
                    </small>
                  </button>
                  <span className="cmo-chat-tools">
                    <button type="button" className="cmo-chat-tool" title="Rename" aria-label={`Rename ${c.title}`} onClick={() => setEditing({ id: c.id, title: c.title })} disabled={busy}>
                      ✎
                    </button>
                    <button type="button" className="cmo-chat-tool" title="Delete" aria-label={`Delete ${c.title}`} onClick={() => onDelete(c.id)} disabled={busy}>
                      ×
                    </button>
                  </span>
                </>
              )}
            </div>
          ))}
        </div>
      ))}
    </aside>
  );
}

export default function CmoChat({ rangeKey, from, to, rangeLabel, prompts, model, keySet, cap, savedQa, initialChatId }: { rangeKey: string; from?: string; to?: string; rangeLabel: string; prompts: CmoPrompt[]; model: string; keySet: boolean; cap: number; savedQa: QaEntry[]; initialChatId?: string | null }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [entries, setEntries] = useState<QaEntry[]>(savedQa);
  const [showMemory, setShowMemory] = useState(false);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const activeRef = useRef<string | null>(null);
  activeRef.current = activeId;

  async function refreshList(): Promise<ChatSummary[]> {
    try {
      const res = await fetch("/api/admin/cmo/chats");
      const body = (await res.json()) as { ok?: boolean; chats?: ChatSummary[]; error?: string };
      if (!res.ok || !body.ok || !body.chats) throw new Error(body.error ?? `HTTP ${res.status}`);
      setChats(body.chats);
      setListError(null);
      return body.chats;
    } catch (e) {
      setListError(`The chat list could not be loaded: ${(e as Error).message}`);
      return [];
    }
  }

  async function openChat(id: string) {
    setLoading(id);
    try {
      const res = await fetch(`/api/admin/cmo/chats/${encodeURIComponent(id)}`);
      const body = (await res.json()) as { ok?: boolean; chat?: { id: string; turnList: Turn[] }; error?: string };
      if (!res.ok || !body.ok || !body.chat) {
        if (res.status === 404) {
          setChats((cs) => cs.filter((c) => c.id !== id));
          if (activeRef.current === id) newChat();
        }
        return;
      }
      setTurns(body.chat.turnList);
      setActiveId(body.chat.id);
      try {
        window.localStorage.setItem(LAST_CHAT_KEY, body.chat.id);
      } catch {
        /* storage blocked: the chat still opens */
      }
    } finally {
      setLoading(null);
    }
  }

  function newChat() {
    setTurns([]);
    setActiveId(null);
    try {
      window.localStorage.removeItem(LAST_CHAT_KEY);
    } catch {
      /* storage blocked */
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await refreshList();
      if (cancelled) return;
      let remembered: string | null = null;
      try {
        remembered = window.localStorage.getItem(LAST_CHAT_KEY);
      } catch {
        remembered = null;
      }
      const want = initialChatId || remembered;
      if (want && list.some((c) => c.id === want)) await openChat(want);
      else if (want) newChat();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function rename(id: string, title: string) {
    const res = await fetch(`/api/admin/cmo/chats/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) });
    if (res.ok) setChats((cs) => cs.map((c) => (c.id === id ? { ...c, title } : c)));
  }

  async function remove(id: string) {
    const c = chats.find((x) => x.id === id);
    if (!window.confirm(`Delete the chat "${c?.title ?? id}"? This cannot be undone.`)) return;
    const res = await fetch(`/api/admin/cmo/chats/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok || res.status === 404) {
      setChats((cs) => cs.filter((x) => x.id !== id));
      if (activeRef.current === id) newChat();
    }
  }

  async function ask(text: string, title: string) {
    const content = text.trim();
    if (!content || busy) return;
    const next: Turn[] = [...turns, { role: "user", content, title, at: new Date().toISOString() }];
    setTurns(next);
    setDraft("");
    setBusy(title);
    const chatId = activeRef.current;
    try {
      const res = await fetch("/api/admin/cmo/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next.map((t) => ({ role: t.role, content: t.content })), range: rangeKey, from, to, chatId, title }),
      });
      const body = (await res.json()) as {
        ok?: boolean;
        reply?: string;
        questions?: string[];
        model?: string;
        error?: string;
        context?: { chars: number; adsListed: number; adsSummarised: number; truncated: boolean };
        durationMs?: number;
        usage?: Turn["usage"];
        chatId?: string | null;
        chatTitle?: string | null;
      };
      if (body.chatId) {
        setActiveId(body.chatId);
        try {
          window.localStorage.setItem(LAST_CHAT_KEY, body.chatId);
        } catch {
          /* storage blocked */
        }
      }
      if (!res.ok || !body.ok) {
        setTurns([...next, { role: "assistant", content: "", title, error: body.error ?? `The CMO did not answer (${res.status}).`, at: new Date().toISOString() }]);
        return;
      }
      setTurns([...next, { role: "assistant", content: body.reply ?? "", title, questions: body.questions ?? [], model: body.model, usage: body.usage, at: new Date().toISOString(), meta: body.context ? { ...body.context, durationMs: body.durationMs ?? 0 } : undefined }]);
    } catch (e) {
      setTurns([...next, { role: "assistant", content: "", title, error: `The CMO did not answer: ${(e as Error).message}`, at: new Date().toISOString() }]);
    } finally {
      setBusy(null);
      void refreshList();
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
    <div className="cmo cmo-layout" data-cmo-chat data-cmo-range={rangeKey}>
      <ChatList chats={chats} activeId={activeId} busy={busy !== null || loading !== null} onOpen={openChat} onNew={newChat} onRename={rename} onDelete={remove} />
      <div className="cmo-main">
        {listError ? <p className="note">{listError}</p> : null}
        <div className="cmo-prompts" data-cmo-prompts={prompts.length}>
          {prompts.map((p) => (
            <button key={p.key} type="button" className="btn btn-secondary cmo-prompt" onClick={() => ask(p.prompt, p.label)} disabled={!keySet || busy !== null} title={p.prompt}>
              {p.label}
            </button>
          ))}
          <button type="button" className="btn btn-secondary cmo-prompt cmo-prompt-memory" onClick={() => setShowMemory((v) => !v)}>
            {showMemory ? "Hide memory" : `CMO memory (${entries.length})`}
          </button>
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
          {loading ? <div className="cmo-empty">Opening the chat…</div> : null}
          {turns.length === 0 && !loading ? (
            <div className="cmo-empty">
              <p>
                Pick a built-in prompt or ask anything about the ads, the funnel or the funder for <b>{rangeLabel}</b>. The CMO reads the account cards, the active ads, the enrollments by ad, the Army vs Veteran split, the NGT figures, the By ad table and the rep funnel for that range, plus the business background in config/cmo-context.md. It recommends; it cannot change anything. Every chat is saved in the list on the left.
              </p>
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
                  {t.usage ? usageLine(t.usage) : ""}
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
                          <QuestionBox key={`${activeId ?? "new"}-${i}-${j}`} question={q} chatId={activeId} saved={Boolean(t.savedQuestions?.includes(q))} onSaved={setEntries} />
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
          <textarea className="cmo-textarea" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={keySet ? "Ask the CMO anything about the ads, the funnel or the funder…" : "ANTHROPIC_API_KEY is not set; the CMO cannot answer."} rows={3} disabled={!keySet || busy !== null} />
          <div className="cmo-row">
            <button type="submit" className="btn" disabled={!keySet || busy !== null || !draft.trim()}>
              {busy ? "Thinking…" : "Ask the CMO"}
            </button>
            <span className="note">
              Live numbers are capped at {Math.round(cap / 1000)}k characters; beyond the top 50 ads the rest are summarised. The system prompt and the live numbers are cached by the API between questions, so follow-ups cost less.
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}
