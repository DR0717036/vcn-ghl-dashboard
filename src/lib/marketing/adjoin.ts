// Per-ad attribution: which Meta ad, ad set or campaign a GHL contact came
// from (owner request 2026-12-16; docs/DECISIONS.md #107). Pure, no imports,
// so tests/ad-attribution.test.mjs can load it directly; the cache reads and
// the page rows are in src/lib/marketing/outcomes.ts (adTable).
//
// The join: the contact's AD ID first, then its Adset ID, then its Campaign
// ID (the first non-empty id wins, whether or not the Meta cache knows it);
// a contact with none of the three falls back to the campaign it is tagged
// with (config/marketing.json, the funnel's own attribution), so every
// contact lands in exactly one row and the rows add up to the funnel.

export interface AdIndex {
  /** Meta ad id → its ad set, campaign and account. */
  ads: Map<string, { adsetId: string | null; campaignId: string | null; accountId: string }>;
  /** Meta ad set id → its campaign and account. */
  adsets: Map<string, { campaignId: string | null; accountId: string }>;
  /** Meta campaign id → its account. */
  campaigns: Map<string, { accountId: string }>;
}

export type JoinLevel = "ad" | "adset" | "campaign" | "group" | "none";

export interface Attribution {
  /** Which id decided it ("ad", "adset", "campaign"), "group" for the tag/source fallback, "none" when nothing matched. */
  level: JoinLevel;
  adId: string | null;
  adsetId: string | null;
  campaignId: string | null;
  accountId: string | null;
  /** True when the deciding id is in the Meta cache (so names and spend exist); false for an id Meta never sent us (another account, or a deleted object). */
  known: boolean;
  /** The marketing campaign group (tag/source) the contact belongs to, whatever the ids say. */
  groupKey: string;
}

export interface ContactIds {
  adId: string | null;
  adsetId: string | null;
  campaignId: string | null;
  /** The group key from the tags / source (the funnel's attribution); the caller passes its "No campaign" key when none. */
  groupKey: string;
}

/** Join one contact to the Meta hierarchy: ad id, then ad set id, then campaign id, then the tag/source group. */
export function joinContact(c: ContactIds, index: AdIndex): Attribution {
  if (c.adId) {
    const ad = index.ads.get(c.adId);
    const adsetId = ad?.adsetId ?? c.adsetId ?? null;
    const as = adsetId ? index.adsets.get(adsetId) : undefined;
    const campaignId = ad?.campaignId ?? as?.campaignId ?? c.campaignId ?? null;
    const cp = campaignId ? index.campaigns.get(campaignId) : undefined;
    return { level: "ad", adId: c.adId, adsetId, campaignId, accountId: ad?.accountId ?? as?.accountId ?? cp?.accountId ?? null, known: Boolean(ad), groupKey: c.groupKey };
  }
  if (c.adsetId) {
    const as = index.adsets.get(c.adsetId);
    const campaignId = as?.campaignId ?? c.campaignId ?? null;
    const cp = campaignId ? index.campaigns.get(campaignId) : undefined;
    return { level: "adset", adId: null, adsetId: c.adsetId, campaignId, accountId: as?.accountId ?? cp?.accountId ?? null, known: Boolean(as), groupKey: c.groupKey };
  }
  if (c.campaignId) {
    const cp = index.campaigns.get(c.campaignId);
    return { level: "campaign", adId: null, adsetId: null, campaignId: c.campaignId, accountId: cp?.accountId ?? null, known: Boolean(cp), groupKey: c.groupKey };
  }
  return { level: "group", adId: null, adsetId: null, campaignId: null, accountId: null, known: false, groupKey: c.groupKey };
}

export type ViewLevel = "ad" | "adset" | "campaign";

/**
 * The row key an attribution falls in for a view. In the "ad" view a contact
 * known only to its ad set sits in an "ad set only" row, one known only to its
 * campaign in a "campaign only" row, and a contact with no ids in its tag
 * group's row; the ad set and campaign views roll the finer levels up.
 */
export function rowKeyFor(a: Attribution, view: ViewLevel): string {
  if (view === "ad") {
    if (a.level === "ad") return `ad:${a.adId}`;
    if (a.level === "adset") return `adset:${a.adsetId}`;
    if (a.level === "campaign") return `campaign:${a.campaignId}`;
    return `group:${a.groupKey}`;
  }
  if (view === "adset") {
    if (a.level === "ad" || a.level === "adset") return `adset:${a.adsetId ?? "unknown"}`;
    if (a.level === "campaign") return `campaign:${a.campaignId}`;
    return `group:${a.groupKey}`;
  }
  if (a.level === "group" || a.level === "none") return `group:${a.groupKey}`;
  return `campaign:${a.campaignId ?? "unknown"}`;
}

/** The Facebook page named in a GHL contact source such as "Facebook form lead (Veteran Careers Network)", or null. */
export function pageFromSource(source: string | null | undefined): string | null {
  const m = String(source ?? "").match(/facebook\s+form\s+lead\s*\(\s*([^)]+?)\s*\)/i);
  return m ? m[1] : null;
}
