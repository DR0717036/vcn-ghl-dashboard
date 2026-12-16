// Active ads (owner request 2026-12-16; docs/DECISIONS.md #108): only the ads
// Meta reports as ACTIVE (effective_status), cheapest submission first, with
// the three best badged and any ad that spent more than twice the account's
// average cost per submission without a submission flagged. Server component.

import { n, usd } from "@/lib/marketing/format";
import type { ActiveAds } from "@/lib/marketing/outcomes";

const money = (v: number | null) => (v === null ? "—" : usd(v));

export default function ActiveAdsTable({ data, rangeLabel }: { data: ActiveAds; rangeLabel: string }) {
  const rows = data.rows;
  const flagged = rows.filter((r) => r.flagged);
  return (
    <div className="mkt-active" data-mkt-active-rows={rows.length} data-mkt-active-flagged={flagged.length}>
      <div className="tp-chart-head">
        <span className="note">
          {n(rows.length)} active ad{rows.length === 1 ? "" : "s"} · {rangeLabel} · sorted by cost per submission, cheapest first
        </span>
        <span className="note">
          Account averages (spend ÷ submissions): {data.accountAvgCps.map((a) => `${a.label} ${a.avgCps === null ? "no submission" : usd(a.avgCps)}`).join(" · ")}
        </span>
      </div>
      <div className="scroll">
        <table className="rep-table mkt-table mkt-active-table">
          <thead>
            <tr>
              <th className="mkt-thumb-col">Creative</th>
              <th>Ad</th>
              <th>Ad set</th>
              <th>Campaign</th>
              <th>Account</th>
              <th>Status</th>
              <th title="The ad set's budget, or the campaign's when the campaign holds it">Budget</th>
              <th className="num" title="Days since Meta's created time for the ad">Days</th>
              <th className="num">Spend</th>
              <th className="num" title="GHL leads in the range carrying this AD ID: Army / Veteran / unknown">Leads A / V / ?</th>
              <th className="num">Subs</th>
              <th className="num">Won</th>
              <th className="num">Cost / sub</th>
              <th className="num">Cost / won</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={14} className="note">
                  Meta reports no active ad.
                </td>
              </tr>
            ) : null}
            {rows.map((r) => (
              <tr key={r.id} className={r.flagged ? "mkt-flagged" : r.best ? "mkt-best" : undefined} data-mkt-active-row={r.id} data-mkt-active-subs={r.submissions} data-mkt-active-spend={r.spend.toFixed(2)}>
                <td className="mkt-thumb-col">
                  {r.thumbnail ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.thumbnail} alt="" width={48} height={48} className="mkt-thumb" loading="lazy" referrerPolicy="no-referrer" />
                  ) : (
                    <span className="mkt-thumb mkt-thumb-none" />
                  )}
                </td>
                <td className="rep-name">
                  <b>{r.name}</b>
                  {r.best ? <span className="pill pill-ok mkt-badge">best #{r.best}</span> : null}
                  {r.flagged ? (
                    <span className="pill pill-warn mkt-badge" title={r.flagReason ?? undefined}>
                      spend, no submission
                    </span>
                  ) : null}
                </td>
                <td className="note">{r.adsetName ?? "—"}</td>
                <td className="note">{r.campaignName ?? "—"}</td>
                <td className="note">{r.accountLabel}</td>
                <td className="note">{r.status}</td>
                <td className="note">
                  {r.dailyBudget !== null ? `${usd(r.dailyBudget)} / day` : r.lifetimeBudget !== null ? `${usd(r.lifetimeBudget)} lifetime` : "—"}
                  {r.budgetFrom === "campaign" ? <span className="note"> · campaign</span> : null}
                </td>
                <td className="num">{r.daysRunning === null ? "—" : n(r.daysRunning)}</td>
                <td className="num">{usd(r.spend)}</td>
                <td className="num">
                  {n(r.leads)} <span className="note">({n(r.army)} / {n(r.veteran)} / {n(r.unknown)})</span>
                </td>
                <td className="num">
                  <b>{n(r.submissions)}</b>
                </td>
                <td className="num">{n(r.won)}</td>
                <td className="num">{money(r.cps)}</td>
                <td className="num">{money(r.cpw)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {flagged.length ? (
        <ul className="note mkt-flag-list">
          {flagged.map((r) => (
            <li key={r.id}>
              <b>{r.name}</b> ({r.accountLabel}): {r.flagReason}
            </li>
          ))}
        </ul>
      ) : (
        <p className="note">No active ad has spent more than twice its account&apos;s average cost per submission without a submission.</p>
      )}
    </div>
  );
}
