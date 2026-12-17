// Ask AI · CMO mode (owner request 2026-12-16; docs/DECISIONS.md #109).
// Admins only by default (config/pages.json); anyone else signed in gets
// 404. The CMO is recommend-only: it reads the same figures the Marketing
// page shows for the selected range, config/marketing-business.json and
// config/cmo-context.md, answers through the Anthropic Messages API with no
// tools, and cannot change anything in Meta or GHL. This page renders the
// chat (CmoChat, client) and the status bar; the numbers are gathered per
// request by /api/admin/cmo/ask.

import { fmtDateTime, fmtRange, isRangeKey, resolveRange, type RangeKey } from "@/lib/dates";
import { getState } from "@/lib/db";
import { requirePage } from "@/lib/guard";
import { cmoSettings } from "@/lib/cmo/ask";
import { CMO_CONTEXT_CAP, CMO_PROMPTS } from "@/lib/cmo/context";
import { savedQa } from "@/lib/cmo/memory";
import { coverage } from "@/lib/metrics";
import BandHeading from "../BandHeading";
import ControlBar from "../ControlBar";
import Motion from "../Motion";
import RangePicker from "../RangePicker";
import Reveal from "../Reveal";
import type { Section } from "../sections";
import CmoChat from "./CmoChat";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

const CMO_SECTION: Section = { id: "cmo", name: "CMO mode", desc: "Recommend-only marketing advice from the Marketing page's numbers for the selected range", icon: "askai" };

export default async function AskAiPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  await requirePage("askAi", "/ask-ai");
  const rangeParam = first(sp.range);
  const key: RangeKey = isRangeKey(rangeParam) ? rangeParam : "this_month";
  const from = first(sp.from);
  const to = first(sp.to);
  const now = new Date();
  const range = resolveRange(key, now, { from, to });
  const cov = coverage();
  const metaAsOf = getState("meta:last_ok_at");
  const settings = cmoSettings();
  const keySet = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const entries = savedQa();
  return (
    <>
      <Reveal />
      <Motion />
      <ControlBar>
        <div className="control-sync">
          <span>
            <b>Last successful sync:</b> {cov.lastCoreSyncOkAt ? fmtDateTime(cov.lastCoreSyncOkAt) : "never"} (GHL) · {metaAsOf ? fmtDateTime(metaAsOf) : "never"} (Meta)
          </span>
          <span>
            <b>Date range the CMO sees:</b> {range.label}, {fmtRange(range.start, range.end, range.partial)}
          </span>
          <span>
            <b>Model:</b> {settings.model} · <span className="pill pill-info">recommend-only</span>
          </span>
        </div>
        <RangePicker active={key} from={from} to={to} basePath="/ask-ai" />
      </ControlBar>

      <section className="band band-dark" id={CMO_SECTION.id}>
        <div className="band-inner">
          <h1 className="page-title">Ask AI</h1>
          <BandHeading s={CMO_SECTION} />
          {!keySet ? (
            <div className="callout callout-warn">
              <b>ANTHROPIC_API_KEY is not set on this server.</b> The CMO cannot answer until it is. Add it to .env locally or to the host&apos;s variables (never in the code); the page and the saved Q&amp;A still work.
            </div>
          ) : null}
          {!metaAsOf ? (
            <div className="callout callout-info">
              <b>No Meta sync has completed yet.</b> The CMO will see GHL figures with zero spend until the first Meta sync finishes (Settings › Mapping).
            </div>
          ) : null}
          <CmoChat
            rangeKey={key}
            from={key === "custom" ? from : undefined}
            to={key === "custom" ? to : undefined}
            rangeLabel={`${range.label} · ${fmtRange(range.start, range.end, range.partial)}`}
            prompts={CMO_PROMPTS}
            model={settings.model}
            keySet={keySet}
            cap={CMO_CONTEXT_CAP}
            savedQa={entries}
            initialChatId={first(sp.chat) ?? null}
          />
        </div>
      </section>
    </>
  );
}
