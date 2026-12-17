// GET    /api/admin/cmo/chats/<id>          → one saved chat with its turns and actions
// PATCH  /api/admin/cmo/chats/<id> {title}  → rename it
// DELETE /api/admin/cmo/chats/<id>          → delete it
// Admins only; a chat that is not the signed-in admin's own answers 404 (so one admin cannot
// read, rename or delete another's). docs/DECISIONS.md #114. Local database only.

import { NextResponse } from "next/server";
import { isDenied } from "@/lib/guard";
import { requireCmoAdmin } from "@/lib/cmo/guard";
import { deleteChat, getChat, renameChat } from "@/lib/cmo/chats";

export const dynamic = "force-dynamic";
const NOT_FOUND = NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  const { id } = await ctx.params;
  const chat = getChat(user.email, id);
  return chat ? NextResponse.json({ ok: true, chat }) : NOT_FOUND;
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  const { id } = await ctx.params;
  let body: { title?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "The request body must be JSON." }, { status: 400 });
  }
  const title = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim() : "";
  if (!title) return NextResponse.json({ ok: false, error: "A title is needed." }, { status: 400 });
  const chat = renameChat(user.email, id, title);
  return chat ? NextResponse.json({ ok: true, chat }) : NOT_FOUND;
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const user = await requireCmoAdmin();
  if (isDenied(user)) return user;
  const { id } = await ctx.params;
  return deleteChat(user.email, id) ? NextResponse.json({ ok: true, deleted: id }) : NOT_FOUND;
}
