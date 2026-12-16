// Enrollments by ad (owner request 2026-12-16; docs/DECISIONS.md #108): every
// ad whose contacts produced at least one won in the range, with cost per
// won, revenue (won x enrollment value) and ROAS. Server component. Won is a
// count; no Opportunity Value here.

import { n, usd } from "@/lib/marketing/format";
import type { enrollmentsByAd } from "@/lib/marketing/outcomes";

type Data = ReturnType<typeof enrollmentsByAd>;
const money = (v: number | null) => (v === null ? "—" : usd(v));
const ratio = (v: number | null) => (v === null ? "—" : `${v.toFixed(2)}×`);

export default function EnrollmentsTable({ data, rangeLabel, value }: { data: Data; rangeLabel: string; value: { army: number; veteran: number } }) {
  const t = data.rows.reduce((s, r) => ({ spend: s.spend + r.spend, won: s.won + r.won, revenue: s.revenue + r.revenue }), { spend: 0, won: 0, revenue: 0 });
  return (
    <div className="mkt-enroll" data-mkt-enroll-rows={data.rows.length} data-mkt-enroll-won={t.won} data-mkt-enroll-total-won={data.totalWon}>
      <div className="tp-chart-head">
        <span className="note">
          {n(data.rows.length)} ad{data.rows.length === 1 ? "" : "s"} with a won · {rangeLabel} · most wons first
        </span>
        <span className="note">
          Revenue = won × {usd(value.army)} (Army) or {usd(value.veteran)} (Veteran)
        </span>
      </div>
      <div className="scroll">
        <table className="rep-table mkt-table mkt-enroll-table">
          <thead>
            <tr>
              <th className="mkt-thumb-col">Creative</th>
              <th>Ad</th>
              <th>Ad set</th>
              <th>Campaign</th>
              <th>Account</th>
              <th>Status</th>
              <th className="num">Spend</th>
              <th className="num" title="Army / Veteran / unknown type">Won (A / V / ?)</th>
              <th className="num">Cost / won</th>
              <th className="num">Revenue</th>
              <th className="num">ROAS</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.length === 0 ? (
              <tr>
                <td colSpan={11} className="note">
                  No ad produced a won in this range.
                </td>
              </tr>
            ) : null}
            {data.rows.map((r) => (
              <tr key={r.id} data-mkt-enroll-row={r.id} data-mkt-enroll-row-won={r.won}>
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
                </td>
                <td className="note">{r.adsetName ?? "—"}</td>
                <td className="note">{r.campaignName ?? "—"}</td>
                <td className="note">{r.accountLabel}</td>
                <td className="note">{r.status ?? "—"}</td>
                <td className="num">{usd(r.spend)}</td>
                <td className="num">
                  <b>{n(r.won)}</b> <span className="note">({n(r.wonArmy)} / {n(r.wonVeteran)} / {n(r.wonUnknown)})</span>
                </td>
                <td className="num">{money(r.cpw)}</td>
                <td className="num">{usd(r.revenue)}</td>
                <td className="num">{ratio(r.roas)}</td>
              </tr>
            ))}
            {data.rows.length ? (
              <tr className="rep-total">
                <td></td>
                <td className="rep-name">
                  <b>All ads with a won</b>
                </td>
                <td colSpan={4}></td>
                <td className="num">{usd(t.spend)}</td>
                <td className="num">
                  <b>{n(t.won)}</b>
                </td>
                <td className="num">{t.won > 0 && t.spend > 0 ? usd(t.spend / t.won) : "—"}</td>
                <td className="num">{usd(t.revenue)}</td>
                <td className="num">{ratio(t.spend > 0 ? t.revenue / t.spend : null)}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <p className="note">
        {n(data.totalWon)} won in the range in all: {n(t.won)} from these ads, {n(data.coarseWon)} from contacts known only to an ad set or campaign, {n(data.outsideWon)} with no Meta id (tag or source only). An unknown-type won counts but earns no revenue here.
      </p>
    </div>
  );
}
