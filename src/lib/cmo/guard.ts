// The CMO routes' gate (docs/DECISIONS.md #109): admins only, and a signed-in
// non-admin gets 404 rather than 403, the same as the Ask AI page the mode
// lives on (config/pages.json: a page a rep may not open does not exist for
// them). src/proxy.ts answers the same one layer earlier. Visitors get 401.

import { NextResponse } from "next/server";
import type { SignedInUser } from "@/auth";
import { requireApiUser, isDenied } from "@/lib/guard";

export const CMO_NOT_FOUND = { ok: false, error: "Not found." };

export async function requireCmoAdmin(): Promise<SignedInUser | NextResponse> {
  const user = await requireApiUser();
  if (isDenied(user)) return user;
  if (user.role !== "admin") return NextResponse.json(CMO_NOT_FOUND, { status: 404 });
  return user;
}
