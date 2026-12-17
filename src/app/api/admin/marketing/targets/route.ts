// GET  /api/admin/marketing/targets            → the targets as set (null = not set)
// POST /api/admin/marketing/targets  { "cps": 250, "cpwVeteran": 1200, "cpwArmy": "" }
//   Saves the Marketing targets (owner request 2026-12-17; docs/DECISIONS.md
//   #110): target cost per submission and target cost per won (Veteran,
//   Army). A blank or null clears a target, and the page falls back to the
//   provisional threshold. Admins only; the dashboard's own SQLite table,
//   never GHL or Meta.

import { NextResponse } from "next/server";
import { isDenied, requireAdminApi } from "@/lib/guard";
import { parseTargetValue, readTargets, saveTargets, TARGET_KEYS, type TargetKey } from "@/lib/marketing/targets";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const user = await requireAdminApi();
  if (isDenied(user)) return user;
  return NextResponse.json({ ok: true, targets: readTargets() });
}

export async function POST(req: Request): Promise<NextResponse> {
  const user = await requireAdminApi();
  if (isDenied(user)) return user;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const values: Partial<Record<TargetKey, number | null>> = {};
    for (const k of TARGET_KEYS) if (k in body) values[k] = parseTargetValue(body[k]);
    if (Object.keys(values).length === 0) throw new Error("Send at least one of cps, cpwVeteran, cpwArmy.");
    const targets = saveTargets(values, user.email);
    console.log(`[marketing] ${user.email} saved marketing targets ${JSON.stringify(values)}`);
    return NextResponse.json({ ok: true, targets, message: "Targets saved. The Marketing page, the emails and the CMO use them from the next load." });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 400 });
  }
}
