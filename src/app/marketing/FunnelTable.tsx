// Funnel by campaign: one row per marketing campaign (config/marketing.json)
// with spend → Meta leads → GHL leads → appointments → submissions →
// enrollments and the cost at each step, the mapped total the tiles use,
// then the campaigns with no connected ad account (GHL outcomes only) and
// "No campaign" for the GHL contacts that carry no campaign tag or source.
// Below it, the Meta side by ad account (Facebook page): spend, Meta leads
// and cost per Meta lead per page. Each count opens the contacts behind it.
// Server component; the drilldown buttons are client islands.

import { n, usd, NO_GROUP, type AccountRow, type GroupRow, type UnmappedRow } from "@/lib/marketing/data";
import { DrilldownButton, LEAD_COLUMNS, APPT_COLUMNS, WON_ROW_COLUMNS, type ColumnKey, type DrilldownSpec } from "../Drilldown";

const SUB_COLUMNS: ColumnKey[] = ["name", "stageReached", "reachedOn", "assignedUser", "pipeline", "source", "tags"];
const money = (v: number | null) => (v === null ? "—" : usd(v));

function cell(which: "leads" | "appts" | "subs" | "won", g: GroupRow, count: number, rangeQuery: string, rangeLabel: string, hook: string) {
  const columns = which === "leads" ? LEAD_COLUMNS : which === "appts" ? APPT_COLUMNS : which === "won" ? WON_ROW_COLUMNS : SUB_COLUMNS;
  const title = which === "leads" ? "Leads created" : which === "appts" ? "Appointments booked" : which === "won" ? "Enrollments (won)" : "Submissions";
  const spec: DrilldownSpec = {
    query: `kind=meta&which=${which}&group=${g.key}&${rangeQuery}`,
    title: `${title} · ${g.label} · ${rangeLabel}`,
    subtitle: g.key === NO_GROUP ? "Contacts that carry no mapped campaign tag or source." : `Contacts attributed to ${g.label} by tag or source.`,
    expected: count,
    columns,
    defaultSort: which === "leads" ? "createdOn" : which === "appts" ? "bookedOn" : which === "won" ? "wonOn" : "reachedOn",
    csvName: `marketing-${g.key}-${which}`,
  };
  return (
    <td className="num" {...{ [hook]: count }}>
      {count > 0 ? <DrilldownButton spec={spec} label={n(count)} /> : <span className="note">0</span>}
    </td>
  );
}

const pctText = (v: number | null) => (v === null ? "—" : `${v.toFixed(2)}%`);

export default function FunnelTable({ groups, mapped, accounts, unmapped, rangeQuery, rangeLabel }: { groups: GroupRow[]; mapped: GroupRow; accounts: AccountRow[]; unmapped: UnmappedRow[]; rangeQuery: string; rangeLabel: string }) {
  const rows = [...groups.filter((g) => g.mapped), mapped, ...groups.filter((g) => !g.mapped && g.key !== NO_GROUP), ...groups.filter((g) => g.key === NO_GROUP)];
  const pageSpend = accounts.reduce((s, a) => s + a.meta.spend, 0);
  const pageLeads = accounts.reduce((s, a) => s + a.meta.leads, 0);
  return (
    <>
      <div className="scroll">
        <table className="rep-table mkt-funnel">
          <thead>
            <tr>
              <th>Campaign</th>
              <th className="num">Spend</th>
              <th className="num">Meta leads</th>
              <th className="num">GHL leads</th>
              <th className="num">Cost / lead</th>
              <th className="num">Appts</th>
              <th className="num">Cost / appt</th>
              <th className="num">Subs</th>
              <th className="num">Cost / sub</th>
              <th className="num">Enrolled</th>
              <th className="num">Cost / enroll</th>
              <th className="num">Opp. Value</th>
              <th className="num">ROAS</th>
              <th className="num">Subs / $1k</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((g) => {
              const total = g.key === "mapped";
              return (
                <tr key={g.key} className={total ? "rep-total" : undefined} data-mkt-group={g.key} data-mkt-g-spend={g.meta.spend.toFixed(2)} data-mkt-g-leads={g.ghl.leads} data-mkt-g-appts={g.ghl.appointments} data-mkt-g-subs={g.ghl.submissions} data-mkt-g-won={g.ghl.enrollments} data-mkt-g-value={g.ghl.oppValue.toFixed(2)}>
                  <td className="rep-name">
                    <b>{g.label}</b>
                    {g.mapped && !total ? <span className="note"> · {n(g.campaigns)} Meta campaign{g.campaigns === 1 ? "" : "s"} with spend</span> : null}
                    {!g.mapped && g.key !== NO_GROUP ? <span className="note"> · no ad account connected: GHL outcomes only</span> : null}
                    {g.key === NO_GROUP ? <span className="note"> · no spend attributed</span> : null}
                  </td>
                  <td className="num">{g.mapped ? usd(g.meta.spend) : "—"}</td>
                  <td className="num">{g.mapped ? n(g.meta.leads) : "—"}</td>
                  {cell("leads", g, g.ghl.leads, rangeQuery, rangeLabel, "data-mkt-cell-leads")}
                  <td className="num">{g.mapped ? money(g.cpl) : "—"}</td>
                  {cell("appts", g, g.ghl.appointments, rangeQuery, rangeLabel, "data-mkt-cell-appts")}
                  <td className="num">{g.mapped ? money(g.cpa) : "—"}</td>
                  {cell("subs", g, g.ghl.submissions, rangeQuery, rangeLabel, "data-mkt-cell-subs")}
                  <td className="num">{g.mapped ? money(g.cps) : "—"}</td>
                  {cell("won", g, g.ghl.enrollments, rangeQuery, rangeLabel, "data-mkt-cell-won")}
                  <td className="num">{g.mapped ? money(g.cpe) : "—"}</td>
                  <td className="num">{usd(g.ghl.oppValue)}</td>
                  <td className="num">{g.mapped ? (g.roas === null ? "—" : `${g.roas.toFixed(2)}×`) : "—"}</td>
                  <td className="num">{g.mapped ? (g.subsPer1k === null ? "—" : g.subsPer1k.toFixed(1)) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="note">
        Spend and Leads (Meta) come from Meta; every other count is GHL&apos;s own figure for the range, filtered by the contact&apos;s campaign (tag or source). Cost / lead uses Meta leads. Opp. Value is the Opportunity Value on the enrollments at the won
        event, not revenue. ROAS = Opp. Value ÷ spend. Subs / $1k = submissions per $1,000 of spend. A campaign marked &quot;no ad account connected&quot; has GHL contacts but no Meta campaigns mapped to it, so it has no spend or cost and is left out of
        the mapped total.
      </p>
      <div className="label kpi-notes-title">By page (ad account)</div>
      {accounts.length === 0 ? (
        <p className="note">No ad account has been read from Meta yet.</p>
      ) : (
        <div className="scroll">
          <table className="rep-table mkt-pages" data-mkt-pages={accounts.length}>
            <thead>
              <tr>
                <th>Page (ad account)</th>
                <th>Campaign</th>
                <th className="num">Spend</th>
                <th className="num">Share</th>
                <th className="num">Impr.</th>
                <th className="num">Clicks</th>
                <th className="num">CTR</th>
                <th className="num">CPM</th>
                <th className="num">CPC</th>
                <th className="num">Meta leads</th>
                <th className="num">Cost / Meta lead</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.masked} data-mkt-account={a.masked} data-mkt-a-spend={a.meta.spend.toFixed(2)} data-mkt-a-leads={a.meta.leads}>
                  <td className="rep-name">
                    <b>{a.label}</b>
                    <span className="note">
                      {" "}
                      · {a.masked} · {n(a.campaigns)} campaign{a.campaigns === 1 ? "" : "s"} with spend
                    </span>
                  </td>
                  <td>{a.groupKey ? a.groupLabel : <span className="pill pill-warn">no default</span>}</td>
                  <td className="num">{usd(a.meta.spend)}</td>
                  <td className="num">{a.share === null ? "—" : `${Math.round(a.share * 100)}%`}</td>
                  <td className="num">{n(a.meta.impressions)}</td>
                  <td className="num">{n(a.meta.clicks)}</td>
                  <td className="num">{pctText(a.ctr)}</td>
                  <td className="num">{money(a.cpm)}</td>
                  <td className="num">{money(a.cpc)}</td>
                  <td className="num">{n(a.meta.leads)}</td>
                  <td className="num">{money(a.cpl)}</td>
                </tr>
              ))}
              <tr className="rep-total" data-mkt-pages-spend={pageSpend.toFixed(2)} data-mkt-pages-leads={pageLeads}>
                <td className="rep-name">
                  <b>All pages</b>
                </td>
                <td></td>
                <td className="num">{usd(pageSpend)}</td>
                <td className="num">{pageSpend > 0 ? "100%" : "—"}</td>
                <td className="num">{n(accounts.reduce((s, a) => s + a.meta.impressions, 0))}</td>
                <td className="num">{n(accounts.reduce((s, a) => s + a.meta.clicks, 0))}</td>
                <td className="num"></td>
                <td className="num"></td>
                <td className="num"></td>
                <td className="num">{n(pageLeads)}</td>
                <td className="num">{pageLeads > 0 ? usd(pageSpend / pageLeads) : "—"}</td>
              </tr>
            </tbody>
          </table>
          <p className="note">
            The Meta side split by the ad account (the Facebook page it advertises), every campaign in the account, mapped or not. GHL records which campaign a contact came from (its tag or source), never which page, so appointments, submissions
            and enrollments are not split by page; compare the pages on spend, leads and cost per Meta lead.
          </p>
        </div>
      )}
      <div className="label kpi-notes-title">Unmapped Meta campaigns in this range</div>
      {unmapped.length === 0 ? (
        <p className="note">Every Meta campaign with spend or leads in the range matches an entry in config/marketing.json.</p>
      ) : (
        <div className="scroll">
          <table className="rep-table mkt-unmapped" data-mkt-unmapped={unmapped.length}>
            <thead>
              <tr>
                <th>Meta campaign</th>
                <th>Account</th>
                <th>Status</th>
                <th className="num">Spend</th>
                <th className="num">Leads (Meta)</th>
              </tr>
            </thead>
            <tbody>
              {unmapped.map((u) => (
                <tr key={u.id}>
                  <td className="rep-name">{u.name}</td>
                  <td>{u.account}</td>
                  <td>{u.status.toLowerCase().replace(/_/g, " ")}</td>
                  <td className="num">{usd(u.spend)}</td>
                  <td className="num">{n(u.leads)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">These campaigns match no name pattern in config/marketing.json and sit in an ad account with no default campaign, so their spend is left out of every cost figure above. Give the account a default campaign, or add a name pattern, to include them.</p>
        </div>
      )}
    </>
  );
}
