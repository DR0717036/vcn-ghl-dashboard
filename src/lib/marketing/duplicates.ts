// Possible duplicate contacts: two contacts with the same email or phone
// created within a few minutes of each other (owner request 2026-12-16;
// docs/DECISIONS.md #107), to confirm that Zapier and GHL's native Facebook
// lead integration are not both creating the same lead. Pure, no imports,
// so tests/ad-attribution.test.mjs can load it directly. Read-only: the
// list is shown, nothing is merged or changed in GHL.

export interface DupContact {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  /** ISO created time (GHL dateAdded). */
  dateAdded: string | null;
  source: string | null;
}

export interface DupPair {
  a: DupContact;
  b: DupContact;
  /** What matched: "email", "phone" or "both". */
  match: "email" | "phone" | "both";
  /** Minutes between the two created times (0 to windowMinutes). */
  minutesApart: number;
}

export const normEmail = (v: string | null | undefined): string | null => {
  const s = String(v ?? "")
    .trim()
    .toLowerCase();
  return s.includes("@") ? s : null;
};

/** Digits only, the last 10 (so +1 555 123 4567 and 5551234567 match); null when fewer than 7 digits. */
export const normPhone = (v: string | null | undefined): string | null => {
  const d = String(v ?? "").replace(/\D/g, "");
  if (d.length < 7) return null;
  return d.slice(-10);
};

/**
 * Pairs of contacts created inside [now - days, now] (at least one of the two) that share an
 * email or a phone and were created within windowMinutes of each other. Each pair once
 * (the earlier contact first), newest pairs first.
 */
export function findDuplicates(contacts: DupContact[], now: Date, opts: { days: number; windowMinutes: number }): DupPair[] {
  const since = now.getTime() - opts.days * 86_400_000;
  const windowMs = opts.windowMinutes * 60_000;
  const t = (c: DupContact) => (c.dateAdded ? Date.parse(c.dateAdded) : NaN);
  const byEmail = new Map<string, DupContact[]>();
  const byPhone = new Map<string, DupContact[]>();
  for (const c of contacts) {
    if (Number.isNaN(t(c))) continue;
    const e = normEmail(c.email);
    const p = normPhone(c.phone);
    if (e) byEmail.set(e, [...(byEmail.get(e) ?? []), c]);
    if (p) byPhone.set(p, [...(byPhone.get(p) ?? []), c]);
  }
  const pairs = new Map<string, DupPair>();
  const consider = (list: DupContact[], how: "email" | "phone") => {
    const sorted = [...list].sort((x, y) => t(x) - t(y));
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        if (a.id === b.id) continue;
        const gap = t(b) - t(a);
        if (gap > windowMs) break; // sorted by time: later ones are further apart still
        if (t(a) < since && t(b) < since) continue; // neither is in the last `days`
        const key = `${a.id}|${b.id}`;
        const prev = pairs.get(key);
        if (prev) {
          if (prev.match !== how) prev.match = "both";
        } else {
          pairs.set(key, { a, b, match: how, minutesApart: Math.round((gap / 60_000) * 10) / 10 });
        }
      }
    }
  };
  for (const list of byEmail.values()) if (list.length > 1) consider(list, "email");
  for (const list of byPhone.values()) if (list.length > 1) consider(list, "phone");
  return [...pairs.values()].sort((x, y) => t(y.b) - t(x.b) || x.a.id.localeCompare(y.a.id));
}
