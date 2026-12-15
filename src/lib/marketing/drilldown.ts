// Marketing page drilldowns: the GHL contacts behind one funnel step of one
// campaign group (or all mapped groups). Each list is the same list the
// dashboard's own card uses, filtered by the contact's campaign group, so
// the row count equals the figure on the page. The only GHL calls are the
// read-only GET /contacts/{id} that enrich() makes for email and phone.

import { apptDrillRows, bookedIn } from "@/lib/appointments";
import { wonEventsBetween } from "@/lib/commission";
import { getDb } from "@/lib/db";
import type { DateRange } from "@/lib/dates";
import { enrich, type DrillResult, type EventLike } from "@/lib/drilldown";
import { buildLeads, leadRow } from "@/lib/leads";
import { trackedMilestones } from "@/lib/mapping-config";
import { groupForContact, isOnMeta, marketingConfig } from "@/lib/marketing/config";
import { NO_GROUP, NO_GROUP_LABEL } from "@/lib/marketing/data";
import { userNames } from "@/lib/milestones";
import { submissionLedger } from "@/lib/submissions";

type ContactLite = { id: string; tags: string | null; source: string | null };

function groupKeysOf(ids: (string | null)[]): Map<string, string> {
  const cfg = marketingConfig();
  const out = new Map<string, string>();
  const uniq = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  const db = getDb();
  for (let i = 0; i < uniq.length; i += 500) {
    const chunk = uniq.slice(i, i + 500);
    for (const c of db.prepare(`SELECT id, tags, source FROM contacts WHERE id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as unknown as ContactLite[]) {
      let tags: string[] = [];
      try {
        tags = c.tags ? (JSON.parse(c.tags) as string[]) : [];
      } catch {
        tags = [];
      }
      out.set(c.id, groupForContact(tags, c.source, cfg)?.key ?? NO_GROUP);
    }
  }
  return out;
}

function inGroup(groupKey: string, group: string, cfg = marketingConfig()): boolean {
  if (group === "mapped") return cfg.campaigns.some((g) => g.key === groupKey && isOnMeta(g, cfg));
  return groupKey === group;
}

function groupLabel(group: string): string {
  if (group === "mapped") return "all mapped campaigns (those with a connected ad account)";
  if (group === NO_GROUP) return NO_GROUP_LABEL;
  return marketingConfig().campaigns.find((g) => g.key === group)?.label ?? group;
}

export async function metaDrilldown(which: string, group: string, range: DateRange): Promise<DrillResult | null> {
  const cfg = marketingConfig();
  if (group !== "mapped" && group !== NO_GROUP && !cfg.campaigns.some((g) => g.key === group)) return null;
  const label = groupLabel(group);
  const at = new Date().toISOString();
  if (which === "leads") {
    const names = userNames();
    const leads = buildLeads(range).filter((l) => inGroup(groupForContact(l.tags, l.sourceLabel === "Unknown" ? null : l.sourceLabel, cfg)?.key ?? NO_GROUP, group, cfg));
    const rows = leads.map((l) => leadRow(l, names));
    return { ok: true, title: `Leads created · ${label}`, rows, count: rows.length, detailsNote: null, fetchedAt: at };
  }
  if (which === "appts") {
    const appts = bookedIn(range.start.toISOString(), range.end.toISOString());
    const groups = groupKeysOf(appts.map((a) => a.contactId));
    const list = appts.filter((a) => inGroup(a.contactId ? (groups.get(a.contactId) ?? NO_GROUP) : NO_GROUP, group, cfg));
    const rows = apptDrillRows(list);
    return { ok: true, title: `Appointments booked · ${label}`, rows, count: rows.length, detailsNote: null, fetchedAt: at };
  }
  if (which === "subs") {
    const ledger = submissionLedger(range.start, range.end);
    const groups = groupKeysOf(ledger.map((l) => l.contactId));
    const stageOf = new Map(trackedMilestones().map((m) => [m.key, m.stageName]));
    const events: EventLike[] = ledger
      .filter((l) => inGroup(l.contactId ? (groups.get(l.contactId) ?? NO_GROUP) : NO_GROUP, group, cfg))
      .map((l) => ({ contact_id: l.contactId, opportunity_id: l.opportunityId, event_time: l.time, assigned_to_at_event: l.userId, value_at_event: null, stageReached: stageOf.get(l.key) ?? l.key, milestoneKey: l.key }));
    const { rows, detailsNote } = await enrich(events);
    return { ok: true, title: `Submissions · ${label}`, rows, count: rows.length, detailsNote, fetchedAt: at };
  }
  if (which === "won") {
    const wons = wonEventsBetween(range.start, range.end);
    const groups = groupKeysOf(wons.map((w) => w.contactId));
    const events: EventLike[] = wons
      .filter((w) => inGroup(w.contactId ? (groups.get(w.contactId) ?? NO_GROUP) : NO_GROUP, group, cfg))
      .map((w) => ({ contact_id: w.contactId, opportunity_id: w.opportunityId, event_time: w.wonAt, assigned_to_at_event: w.userId, value_at_event: w.value, stageReached: "Won", milestoneKey: "won", pipelineId: w.pipelineId, stageAtEvent: w.stageId }));
    const { rows, detailsNote } = await enrich(events);
    return { ok: true, title: `Enrollments (won) · ${label}`, rows, count: rows.length, detailsNote, fetchedAt: at };
  }
  return null;
}
