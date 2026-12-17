// GET  /api/admin/cmo/chats          → the signed-in admin's saved CMO chats, newest activity first
// POST /api/admin/cmo/chats {title?, rangeKey?, from?, to?, turns?} → saves a chat (the page normally
//      saves through /api/admin/cmo/ask; this is for restoring or importing one, and for the tests).
// Admins only (404 for anyone else signed in, 401 for a visitor); every chat is scoped to the
// admin's own email. docs/DECISIONS.md #114. Local database only; never GHL or Meta.

import { NextResponse } from "next/server";
import { isDenied } from "@/lib/guard";
import { requireCmoAdmin } from "@/lib/cmo/guard";
import { createChat, listChats, type StoredTurn } from "@/lib/cmo/chats";

export const dynamic = "force-dynamic";

const str = (v: unknown, max: number): string | undefined => (typeof v === "string" ? v.slice(0, max) : undefined);
const strs = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 20) : undefined);

/** Only the known fields of a turn, with sane sizes; null when the turn is not usable. */
function sanitiseTurn(raw: unknown, at: string): StoredTurn | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  if (t.role !== "user" && t.role !== "assistant") return null;
  if (typeof t.content !== "string") return null;
  const out: StoredTurn = { role: t.role, content: t.content.slice(0, 60_000), at: str(t.at, 40) ?? at };
  const title = str(t.title, 200);
  if (title) out.title = title;
  const q = strs(t.questions);
  if (q) out.questions = q;
  const sq = strs(t.savedQuestions);
  if (sq) out.savedQuestions = sq;
  const model = str(t.model, 80);
  if (model) out.model = model;
  const error = str(t.error, 2000);
  if (error) out.error = error;
  if (t.partial === true) out.partial = true;
  if (t.meta && typeof t.meta === "object") {
    const m = t.meta as Record<string, unknown>;
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    out.meta = { chars: n(m.chars), adsListed: n(m.adsListed), adsSummarised: n(m.adsSummarised), truncated: Boolean(m.truncated), durationMs: n(m.durationMs) };
  }
  if (t.usage && typeof t.usage === "object") {
    const u = t.usage as Record<string, unknown>;
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    out.usage = { inputTokens: n(u.inputTokens), outputTokens: n(u.outputTokens), cacheReadTokens: n(u.cacheReadTokens), cacheWriteTokens: n(u.cacheWriteTokens), costUsd: typeof u.costUsd === "number" ? u.costUsd : null };
  }
  return out;
}

export async function GET(): Promise<NextResponse> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  return NextResponse.json({ ok: true, chats: listChats(user.email) });
}

export async function POST(req: Request): Promise<NextResponse> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  let body: { title?: unknown; rangeKey?: unknown; from?: unknown; to?: unknown; turns?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "The request body must be JSON." }, { status: 400 });
  }
  const now = new Date().toISOString();
  const rawTurns = Array.isArray(body.turns) ? body.turns.slice(0, 400) : [];
  const turns = rawTurns.map((t) => sanitiseTurn(t, now)).filter((t): t is StoredTurn => t !== null);
  if (rawTurns.length && turns.length !== rawTurns.length) return NextResponse.json({ ok: false, error: "Every turn needs a role (user or assistant) and text content." }, { status: 400 });
  const chat = createChat(user.email, { title: str(body.title, 120), rangeKey: str(body.rangeKey, 40) ?? null, from: str(body.from, 20) ?? null, to: str(body.to, 20) ?? null, turns });
  return NextResponse.json({ ok: true, chat }, { status: 201 });
}
