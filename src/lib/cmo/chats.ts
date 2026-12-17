// Saved CMO chats (owner request 2026-12-17; docs/DECISIONS.md #114): every
// chat on the Ask AI page is stored in the dashboard's SQLite per admin
// user, so it can be reopened later with its answers, PDF buttons and the
// CMO's unanswered questions. One row per chat: the turns as JSON (each with
// its time, the model that answered, the tokens used), the saved-Q&A actions
// taken from it, the range it was asked about. Every read and write is
// scoped to the signed-in admin's email, so one admin never sees another's
// chats. The newest CHATS_KEPT_PER_USER chats per user are kept; older ones
// are pruned when a new one is created. Local database only; never GHL or
// Meta. There is no separate backup job in this repo: the chats live in the
// same cache file as everything else.

import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { CHATS_KEPT_PER_USER, chatTitle } from "./chatRules";

export interface StoredTurn {
  role: "user" | "assistant";
  content: string;
  /** ISO time the turn was recorded. */
  at: string;
  /** For a user turn: the prompt label ("Weekly review") or "Question"; for an assistant turn: the title of the question it answers. */
  title?: string;
  questions?: string[];
  /** Questions from this turn whose answers were saved to CMO memory (the box shows as saved when the chat is reopened). */
  savedQuestions?: string[];
  model?: string;
  error?: string;
  /** True when `content` is only the part of the answer that arrived before the model call failed. */
  partial?: boolean;
  meta?: { chars: number; adsListed: number; adsSummarised: number; truncated: boolean; durationMs: number };
  usage?: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costUsd: number | null };
}

export interface ChatAction {
  at: string;
  kind: "save_qa";
  question: string;
  answer: string;
}

export interface ChatSummary {
  id: string;
  title: string;
  mode: string;
  rangeKey: string | null;
  from: string | null;
  to: string | null;
  model: string | null;
  createdAt: string;
  updatedAt: string;
  turns: number;
}

export interface Chat extends ChatSummary {
  turnList: StoredTurn[];
  actions: ChatAction[];
}

interface Row {
  id: string;
  user_email: string;
  mode: string;
  title: string;
  range_key: string | null;
  range_from: string | null;
  range_to: string | null;
  model: string | null;
  created_at: string;
  updated_at: string;
  turns_json: string;
  actions_json: string;
}

const norm = (email: string) => email.trim().toLowerCase();
const parse = <T>(s: string, fallback: T): T => {
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};
const summary = (r: Row): ChatSummary => ({ id: r.id, title: r.title, mode: r.mode, rangeKey: r.range_key, from: r.range_from, to: r.range_to, model: r.model, createdAt: r.created_at, updatedAt: r.updated_at, turns: parse<unknown[]>(r.turns_json, []).length });
const full = (r: Row): Chat => ({ ...summary(r), turnList: parse<StoredTurn[]>(r.turns_json, []), actions: parse<ChatAction[]>(r.actions_json, []) });

/** The user's chats, newest activity first. */
export function listChats(email: string): ChatSummary[] {
  const rows = getDb().prepare(`SELECT * FROM cmo_chats WHERE user_email = ? ORDER BY updated_at DESC, created_at DESC`).all(norm(email)) as unknown as Row[];
  return rows.map(summary);
}

/** One chat with its turns, or null when it is not this user's (or does not exist). */
export function getChat(email: string, id: string): Chat | null {
  const r = getDb().prepare(`SELECT * FROM cmo_chats WHERE user_email = ? AND id = ?`).get(norm(email), id) as unknown as Row | undefined;
  return r ? full(r) : null;
}

/** A new chat for the user; the title comes from the first user turn unless given. Prunes the user's oldest chats beyond the kept count. */
export function createChat(email: string, opts: { title?: string; mode?: string; rangeKey?: string | null; from?: string | null; to?: string | null; model?: string | null; turns?: StoredTurn[]; now?: Date }): Chat {
  const now = (opts.now ?? new Date()).toISOString();
  const turns = opts.turns ?? [];
  const firstUser = turns.find((t) => t.role === "user");
  const title = (opts.title ?? "").trim() || chatTitle(firstUser?.content ?? "");
  const id = randomUUID();
  const db = getDb();
  db.prepare(`INSERT INTO cmo_chats (id, user_email, mode, title, range_key, range_from, range_to, model, created_at, updated_at, turns_json, actions_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]')`).run(
    id,
    norm(email),
    opts.mode ?? "cmo",
    title,
    opts.rangeKey ?? null,
    opts.from ?? null,
    opts.to ?? null,
    opts.model ?? null,
    now,
    now,
    JSON.stringify(turns),
  );
  pruneChats(email);
  return getChat(email, id)!;
}

/** Append turns to the user's chat (the user's question and the CMO's answer); records the model that answered. Returns the chat, or null when it is not theirs. */
export function appendTurns(email: string, id: string, turns: StoredTurn[], model: string | null | undefined, now: Date = new Date()): Chat | null {
  const chat = getChat(email, id);
  if (!chat) return null;
  const all = [...chat.turnList, ...turns];
  const title = chat.title === "New chat" ? chatTitle(all.find((t) => t.role === "user")?.content ?? "") : chat.title;
  getDb()
    .prepare(`UPDATE cmo_chats SET turns_json = ?, model = COALESCE(?, model), title = ?, updated_at = ? WHERE user_email = ? AND id = ?`)
    .run(JSON.stringify(all), model ?? null, title, now.toISOString(), norm(email), id);
  return getChat(email, id);
}

export function renameChat(email: string, id: string, title: string, now: Date = new Date()): Chat | null {
  const t = title.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!t) return getChat(email, id);
  const r = getDb().prepare(`UPDATE cmo_chats SET title = ?, updated_at = updated_at WHERE user_email = ? AND id = ?`).run(t, norm(email), id);
  void now;
  return r.changes ? getChat(email, id) : null;
}

export function deleteChat(email: string, id: string): boolean {
  return getDb().prepare(`DELETE FROM cmo_chats WHERE user_email = ? AND id = ?`).run(norm(email), id).changes > 0;
}

/** Record a saved-Q&A action on the chat and mark the question as saved on the latest assistant turn that asked it. */
export function recordAction(email: string, id: string, action: ChatAction): Chat | null {
  const chat = getChat(email, id);
  if (!chat) return null;
  const turns = chat.turnList.map((t) => ({ ...t }));
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const t = turns[i];
    if (t.role === "assistant" && t.questions?.includes(action.question)) {
      t.savedQuestions = Array.from(new Set([...(t.savedQuestions ?? []), action.question]));
      break;
    }
  }
  getDb()
    .prepare(`UPDATE cmo_chats SET turns_json = ?, actions_json = ?, updated_at = ? WHERE user_email = ? AND id = ?`)
    .run(JSON.stringify(turns), JSON.stringify([...chat.actions, action]), action.at, norm(email), id);
  return getChat(email, id);
}

/** Keep the user's newest `keep` chats (by last activity); delete the rest. Returns how many were deleted. */
export function pruneChats(email: string, keep: number = CHATS_KEPT_PER_USER): number {
  const db = getDb();
  const ids = db.prepare(`SELECT id FROM cmo_chats WHERE user_email = ? ORDER BY updated_at DESC, created_at DESC LIMIT -1 OFFSET ?`).all(norm(email), keep) as unknown as { id: string }[];
  if (ids.length === 0) return 0;
  const del = db.prepare(`DELETE FROM cmo_chats WHERE user_email = ? AND id = ?`);
  db.exec("BEGIN");
  try {
    for (const { id } of ids) del.run(norm(email), id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return ids.length;
}
