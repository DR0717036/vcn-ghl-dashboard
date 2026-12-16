// The three GHL contact custom fields the native Facebook lead integration
// fills on every new lead: "AD ID", "Adset ID" and "Campaign ID" (Meta's
// numeric ids). Owner request 2026-12-16 (docs/DECISIONS.md #107). This file
// is pure (no imports) so tests/ad-attribution.test.mjs can load it directly.
//
// The field ids are looked up once per sync by NAME, case-insensitive, from
// GET /locations/{id}/customFields (read-only), and the values are read off
// each contact's customFields list in the contacts list reply, so the sync
// makes one extra GET per run and none per contact.

export interface AdFieldIds {
  adId: string | null;
  adsetId: string | null;
  campaignId: string | null;
  /** The field names that were not found (for the Mapping page). */
  missing: string[];
}

export interface AdIds {
  adId: string | null;
  adsetId: string | null;
  campaignId: string | null;
}

/** The names accepted for each field, lowercased with spaces collapsed. */
const NAMES: { key: keyof AdIds; label: string; accept: string[] }[] = [
  { key: "adId", label: "AD ID", accept: ["ad id", "ad_id", "adid"] },
  { key: "adsetId", label: "Adset ID", accept: ["adset id", "adset_id", "ad set id", "adsetid"] },
  { key: "campaignId", label: "Campaign ID", accept: ["campaign id", "campaign_id", "campaignid"] },
];

const normName = (s: string | null | undefined): string =>
  String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

/** Pick the three field ids out of the custom-fields list by name (case-insensitive). Contact-model fields only; when a name appears twice, the first wins. */
export function pickAdFieldIds(fields: { id: string; name?: string | null; model?: string | null }[]): AdFieldIds {
  const out: AdFieldIds = { adId: null, adsetId: null, campaignId: null, missing: [] };
  for (const spec of NAMES) {
    const hit = fields.find((f) => (f.model === undefined || f.model === null || f.model === "contact") && spec.accept.includes(normName(f.name)));
    if (hit && hit.id) out[spec.key] = hit.id;
    else out.missing.push(spec.label);
  }
  return out;
}

/** A Meta id value as stored: digits only, or null when empty / not an id. */
export function cleanMetaId(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const raw = Array.isArray(v) ? v[0] : v;
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const s = String(raw).trim();
  if (!s) return null;
  // Meta ids are numeric; the integration sometimes wraps them (e.g. "ad.123"): keep the digits when that is all there is.
  const m = s.match(/^\D*(\d{5,})\D*$/);
  return m ? m[1] : null;
}

/** The three Meta ids off a contact's customFields list (id + value entries), by the field ids found with pickAdFieldIds. */
export function adIdsOf(customFields: { id?: string | null; value?: unknown }[] | null | undefined, ids: AdFieldIds): AdIds {
  const out: AdIds = { adId: null, adsetId: null, campaignId: null };
  if (!Array.isArray(customFields)) return out;
  for (const f of customFields) {
    if (!f || !f.id) continue;
    if (ids.adId && f.id === ids.adId) out.adId = cleanMetaId(f.value);
    else if (ids.adsetId && f.id === ids.adsetId) out.adsetId = cleanMetaId(f.value);
    else if (ids.campaignId && f.id === ids.campaignId) out.campaignId = cleanMetaId(f.value);
  }
  return out;
}
