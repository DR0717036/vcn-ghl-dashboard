// The "Possible duplicates" card (owner request 2026-12-16; docs/DECISIONS.md
// #107). The "By ad" rows that used to live here are now views of the one
// per-ad computation in src/lib/marketing/outcomes.ts (adTable().views,
// decision #110), so every ad table shares the same leads, type split,
// submissions and wons. Reads the local cache only; nothing here calls GHL.

import { getDb } from "@/lib/db";
import type { ViewLevel } from "@/lib/marketing/adjoin";
import { findDuplicates, type DupContact, type DupPair } from "@/lib/marketing/duplicates";

export type { ViewLevel };

export const DUP_DAYS = 7;
export const DUP_WINDOW_MINUTES = 10;

/** Contacts created in the last 7 days that share an email or phone with another contact created within 10 minutes of them. Read-only. */
export function recentDuplicates(now: Date): DupPair[] {
  const since = new Date(now.getTime() - (DUP_DAYS * 86_400_000 + DUP_WINDOW_MINUTES * 60_000)).toISOString();
  const rows = getDb().prepare(`SELECT id, name, email, phone, date_added AS dateAdded, source FROM contacts WHERE date_added >= ?`).all(since) as unknown as DupContact[];
  return findDuplicates(rows, now, { days: DUP_DAYS, windowMinutes: DUP_WINDOW_MINUTES });
}
