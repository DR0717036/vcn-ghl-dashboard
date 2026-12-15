// POST /api/admin/meta-sync — run the Meta ads sync now (admins only). This
// POST goes to this dashboard's own server; the sync itself only ever sends
// GET requests to Meta (src/lib/meta/http.ts). Used by the button on
// Settings › Mapping to start the first history backfill without waiting
// for the scheduler.

import { NextResponse } from "next/server";
import { isDenied, requireAdminApi } from "@/lib/guard";
import { isMetaSyncRunning, runMetaSync } from "@/lib/meta/sync";

export const dynamic = "force-dynamic";

export async function POST(): Promise<NextResponse> {
  const user = await requireAdminApi();
  if (isDenied(user)) return user;
  if (isMetaSyncRunning()) return NextResponse.json({ ok: false, error: "A Meta sync is already running." }, { status: 409 });
  try {
    const r = await runMetaSync("manual");
    return NextResponse.json(r, { status: r.skipped ? 400 : 200 });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
