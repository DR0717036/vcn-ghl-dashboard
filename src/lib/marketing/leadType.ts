// A contact's lead type from the cache (owner request 2026-12-17;
// docs/DECISIONS.md #110): the pipeline of its most recently updated live
// opportunity first (config/ghl-mapping.json programs), its tags only when it
// has no program opportunity. The rule itself is pure in
// src/lib/marketing/rules.ts (leadTypeFrom); this file does the reads. Used
// by every Marketing figure that splits by type, the NGT section, the emails
// and the CMO context, so all of them agree. Reads the local cache only.

import { getDb } from "@/lib/db";
import { mappingConfig } from "@/lib/mapping-config";
import { businessConfig, type BusinessConfig } from "@/lib/marketing/business";
import { leadTypeFrom, type LiveOpp, type Pipelines, type TypeResult } from "@/lib/marketing/rules";

export type { TypeResult };

export function programPipelines(): Pipelines {
  return { army: mappingConfig.programs.army.pipelineId, veteran: mappingConfig.programs.veteran.pipelineId };
}

export function parseTags(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Live opportunities (not missing from GHL) per contact, for the given contacts. */
export function liveOppsFor(contactIds: Iterable<string>): Map<string, LiveOpp[]> {
  const ids = [...new Set([...contactIds].filter(Boolean))];
  const out = new Map<string, LiveOpp[]>();
  const db = getDb();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const rows = db.prepare(`SELECT contact_id, pipeline_id, updated_at FROM opportunities WHERE missing_since IS NULL AND contact_id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as unknown as { contact_id: string; pipeline_id: string; updated_at: string | null }[];
    for (const r of rows) {
      let list = out.get(r.contact_id);
      if (!list) {
        list = [];
        out.set(r.contact_id, list);
      }
      list.push({ pipelineId: r.pipeline_id, updatedAt: r.updated_at });
    }
  }
  return out;
}

/**
 * The type of every given contact (id → tags JSON as stored). One query per
 * 500 contacts for their live opportunities, then the pure rule.
 */
export function contactTypes(contacts: Iterable<{ id: string; tags: string | null }>, biz: BusinessConfig = businessConfig(), pipelines: Pipelines = programPipelines()): Map<string, TypeResult> {
  const list = [...contacts];
  const opps = liveOppsFor(list.map((c) => c.id));
  const out = new Map<string, TypeResult>();
  for (const c of list) out.set(c.id, leadTypeFrom(opps.get(c.id), parseTags(c.tags), biz.leadTypes, pipelines));
  return out;
}

/** The rule in one sentence, for notes and the CMO. */
export const LEAD_TYPE_RULE_TEXT = "Lead type = the pipeline of the contact's most recently updated live opportunity (Army CA Pipeline → Army, Veteran G.I. Bill → Veteran); tags (army / veteran) only for a contact with no program opportunity; unknown when neither exists.";
