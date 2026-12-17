// Compare Claude model ids inside one family (docs/DECISIONS.md #113): the
// Sunday email carries a one-line notice when the Anthropic models list holds
// a model in the configured model's family whose version sorts newer. Pure
// and import-free so tests/cmo.test.mjs loads it directly. An id is read as
// "claude-<family>-<version segments>": "claude-fable-5-2" is family "fable",
// version [5, 2]; "claude-fable-5" is [5, 0]; an 8-digit date segment is
// not a version. Nothing here switches the model: the configured one stays.

export interface ParsedModelId {
  family: string;
  version: number[];
}

/** family and version of a Claude model id, or null for an id that is not "claude-<family>-<numbers>". */
export function parseModelId(id: string): ParsedModelId | null {
  const m = /^claude-([a-z]+(?:-[a-z]+)*)-(\d+(?:[-.]\d+)*)(?:-\d{8})?$/.exec(id.trim().toLowerCase());
  if (!m) return null;
  const version = m[2].split(/[-.]/).map(Number).filter((x) => Number.isFinite(x) && x < 10_000_000);
  if (version.length === 0) return null;
  return { family: m[1], version };
}

/** Negative when a sorts before b, positive when after, 0 when equal; missing segments count as 0 ("5" = "5-0"). */
export function compareVersions(a: number[], b: number[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export interface ListedModel {
  id: string;
  /** "active" | "deprecated" | "retired" when the API gives it; a model that is not active is never recommended. */
  lifecycle?: string | null;
}

/** The newest listed id in the configured model's family that sorts after it, or null when the configured one is the newest (or unparseable). */
export function newerInFamily(configured: string, listed: ListedModel[]): string | null {
  const cur = parseModelId(configured);
  if (!cur) return null;
  let best: { id: string; version: number[] } | null = null;
  for (const m of listed) {
    if (m.lifecycle && m.lifecycle !== "active") continue;
    const p = parseModelId(m.id);
    if (!p || p.family !== cur.family) continue;
    if (compareVersions(p.version, cur.version) <= 0) continue;
    if (!best || compareVersions(p.version, best.version) > 0) best = { id: m.id, version: p.version };
  }
  return best?.id ?? null;
}

/** The one-line notice for the Sunday email, or null when there is nothing newer. */
export function newerModelNotice(configured: string, newer: string | null): string | null {
  return newer ? `Newer model available: ${newer} (configured: ${configured}).` : null;
}
