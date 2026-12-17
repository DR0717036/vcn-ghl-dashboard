// Account-level placement of leads that carry no usable Meta ad id (owner
// request 2026-12-17; docs/DECISIONS.md #111). Before 2026-12-16 most leads
// arrived through Zapier or manual upload without the AD ID custom field,
// so the account cards, built from ad ids alone, hid most of them. Each such
// lead is placed on an ad account by the first rule that matches, in this
// order, all from config/marketing.json "placement":
//   page   — the contact's source names a Facebook page ("Facebook form lead
//            (<page>)", or the source is the page name itself) that maps to an
//            account;
//   source — the Zapier source / form name (the raw source value) maps to an
//            account;
//   tag    — a contact tag maps to an account (e.g. missioncyber → the
//            Mission Cyber account, vcn26 → the Cyber Careers Network account
//            by default; the map is the config, so the default can change);
//   none   — nothing matched: the lead is "Unplaced" and is never guessed
//            onto an ad or an account.
// Pure: no database, no GHL, no Meta. The sync records the rule per contact
// (src/lib/marketing/placementSync.ts) and Settings › Mapping shows the
// counts; the page computes the same rule at read time so the two agree.

/** The Facebook page named in a GHL source of the form "Facebook form lead (<page>)", else null (the same reading as src/lib/marketing/adjoin.ts pageFromSource; repeated here so this module stays importable without the path alias). */
function pageFromSource(source: string | null | undefined): string | null {
  const m = String(source ?? "").match(/facebook\s+form\s+lead\s*\(\s*([^)]+?)\s*\)/i);
  return m ? m[1] : null;
}

export type PlacementRule = "page" | "source" | "tag" | "none";
export const PLACEMENT_RULES: readonly PlacementRule[] = ["page", "source", "tag", "none"];

/** Keys are lowercase, trimmed; values are the ad account's suffix (its last digits, as config/marketing.json names accounts). */
export interface PlacementConfig {
  pages: Record<string, string>;
  sources: Record<string, string>;
  tags: Record<string, string>;
}

export interface Placement {
  rule: PlacementRule;
  /** The account suffix the rule points at; null for "none". */
  suffix: string | null;
  /** The key that matched (page name, source value or tag). */
  matched: string | null;
}

export const emptyPlacementCounts = (): Record<PlacementRule, number> => ({ page: 0, source: 0, tag: 0, none: 0 });

/** Place one contact by its source and tags. */
export function placeContact(c: { source: string | null | undefined; tags: readonly string[] | null | undefined }, p: PlacementConfig): Placement {
  const src = String(c.source ?? "").trim();
  const page = (pageFromSource(src) ?? src).trim().toLowerCase();
  if (page) {
    for (const [k, suffix] of Object.entries(p.pages)) {
      if (!k) continue;
      if (page === k || page.includes(k)) return { rule: "page", suffix, matched: k };
    }
  }
  if (src) {
    const hit = p.sources[src.toLowerCase()];
    if (hit) return { rule: "source", suffix: hit, matched: src.toLowerCase() };
  }
  const tags = new Set((c.tags ?? []).map((t) => String(t).trim().toLowerCase()));
  for (const [t, suffix] of Object.entries(p.tags)) if (t && tags.has(t)) return { rule: "tag", suffix, matched: t };
  return { rule: "none", suffix: null, matched: null };
}

/** The account id (from the connected accounts) a suffix points at; null when no connected account ends with it. */
export function accountIdForSuffix(suffix: string | null, accountIds: readonly string[]): string | null {
  if (!suffix) return null;
  return accountIds.find((id) => id.replace(/\D/g, "").endsWith(suffix)) ?? null;
}
