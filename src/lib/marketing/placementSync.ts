// The placement pass at the end of each contacts sync (owner request
// 2026-12-17; docs/DECISIONS.md #111): for every contact in the cache, record
// which rule places it on an ad account (src/lib/marketing/placement.ts) —
// "ad" when the contact carries a usable Meta ad id and needs no placement,
// else page / source / tag / none — in two contact columns, and keep a
// summary (counts by rule, all time and for the current month) in the state
// table for Settings › Mapping. Local database only: nothing is read from or
// written to GHL or Meta. The Marketing page applies the same pure rule at
// read time, so the two never disagree on a rule.

import { getDb, setState, getState } from "@/lib/db";
import { nyDayKey } from "@/lib/dates";
import { marketingConfig } from "@/lib/marketing/config";
import { accountIdForSuffix, emptyPlacementCounts, placeContact, type PlacementRule } from "@/lib/marketing/placement";
import { parseTags } from "@/lib/marketing/leadType";
import { metaAccountsList } from "@/lib/meta/store";

export const PLACEMENT_STATE_KEY = "mkt:placement_summary";

export type PlacementSummaryRule = PlacementRule | "ad";

export interface PlacementSummary {
  at: string;
  contacts: number;
  /** Every contact in the cache, by rule ("ad" = carries a usable Meta ad id, no placement needed). */
  all: Record<PlacementSummaryRule, number>;
  /** Contacts created this month (New York), by rule. */
  month: Record<PlacementSummaryRule, number>;
  monthKey: string;
  /** Contacts a rule pointed at an account suffix no connected account ends with (recorded as "none"). */
  unconnected: number;
}

const zero = (): Record<PlacementSummaryRule, number> => ({ ...emptyPlacementCounts(), ad: 0 });

/** Run the pass; returns the summary it stored. */
export function recordPlacements(now: Date = new Date()): PlacementSummary {
  const db = getDb();
  const cfg = marketingConfig();
  const accountIds = metaAccountsList().map((a) => a.id);
  const monthStart = `${nyDayKey(now).slice(0, 7)}-01`;
  const rows = db.prepare(`SELECT id, source, tags, meta_ad_id, date_added FROM contacts`).all() as unknown as { id: string; source: string | null; tags: string | null; meta_ad_id: string | null; date_added: string | null }[];
  const upd = db.prepare(`UPDATE contacts SET place_rule = ?, place_account = ? WHERE id = ? AND (place_rule IS NOT ? OR place_account IS NOT ?)`);
  const summary: PlacementSummary = { at: now.toISOString(), contacts: rows.length, all: zero(), month: zero(), monthKey: monthStart.slice(0, 7), unconnected: 0 };
  db.exec("BEGIN");
  try {
    for (const r of rows) {
      let rule: PlacementSummaryRule = "ad";
      let suffix: string | null = null;
      if (!r.meta_ad_id) {
        const p = placeContact({ source: r.source, tags: parseTags(r.tags) }, cfg.placement);
        const accountId = accountIdForSuffix(p.suffix, accountIds);
        if (p.suffix && !accountId) summary.unconnected += 1;
        rule = accountId ? p.rule : "none";
        suffix = accountId ? p.suffix : null;
      }
      upd.run(rule, suffix, r.id, rule, suffix);
      summary.all[rule] += 1;
      if (r.date_added && nyDayKey(new Date(r.date_added)) >= monthStart) summary.month[rule] += 1;
    }
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* nothing to roll back */
    }
    throw e;
  }
  setState(PLACEMENT_STATE_KEY, JSON.stringify(summary));
  return summary;
}

/** The last stored summary, or null before the first pass. */
export function placementSummary(): PlacementSummary | null {
  const raw = getState(PLACEMENT_STATE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PlacementSummary;
  } catch {
    return null;
  }
}

/** One line for the sync log / summary. */
export function placementLine(s: PlacementSummary): string {
  const f = (r: Record<PlacementSummaryRule, number>) => `ad id ${r.ad} · page ${r.page} · source ${r.source} · tag ${r.tag} · unplaced ${r.none}`;
  return `placement: all contacts ${f(s.all)}; this month ${f(s.month)}${s.unconnected ? `; ${s.unconnected} pointed at an account that is not connected` : ""}`;
}
