// The NGT (funder) card (owner request 2026-12-16; docs/DECISIONS.md #108):
// spend funded since the funder's first day across every connected ad
// account, the Veteran share by lead outcome share, and the month-by-month
// table. Server component; admins only (the page). No Opportunity Value.

import { n, usd } from "@/lib/marketing/format";
import type { NgtData } from "@/lib/marketing/outcomes";
import KpiShell from "../KpiShell";

const money = (v: number | null) => (v === null ? "—" : usd(v));
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

export default function NgtCard({ ngt }: { ngt: NgtData }) {
  const t = ngt.total;
  return (
    <div data-mkt-ngt-spend={t.total.spend.toFixed(2)} data-mkt-ngt-vet-spend={t.veteran.spend.toFixed(2)} data-mkt-ngt-vet-won={t.veteran.won} data-mkt-ngt-months={ngt.months.length}>
      <KpiShell
        id="mkt-ngt"
        className="kpi-title-xl kpi-chart-auto"
        title={`${ngt.name} · spend funded since ${ngt.sinceLabel}`}
        subtitle={`${ngt.covers} · the Veteran share by lead outcome share · month by month`}
        value={
          <div className="stat-pair">
            <div>
              <div className="stat-value">{usd(t.total.spend)}</div>
              <div className="note">Total spend funded</div>
            </div>
            <div>
              <div className="stat-value">{pct(ngt.veteranShare)}</div>
              <div className="note">Veteran share · {usd(t.veteran.spend)}</div>
            </div>
            <div>
              <div className="stat-value">{money(ngt.metrics.veteran.cpw)}</div>
              <div className="note">Cost per Veteran won</div>
            </div>
          </div>
        }
        pill={<span className="pill pill-neutral">{ngt.sinceLabel} → today</span>}
        goalLine={
          <span>
            Veteran: <b>{n(t.veteran.leads)}</b> leads · <b>{n(t.veteran.submissions)}</b> submissions · <b>{n(t.veteran.won)}</b> won · revenue <b>{usd(t.veteran.revenue)}</b> at {usd(ngt.value.veteran)} per won
          </span>
        }
        deltaLine={
          <span>
            Not {ngt.name}-earning: <b>{usd(ngt.notEarningSpend)}</b> (Army {usd(t.army.spend)} + unattributed {usd(t.unattributed.spend)})
          </span>
        }
        body={
          <div className="scroll">
            <table className="rep-table mkt-table mkt-ngt-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="num">Spend funded</th>
                  <th className="num">Veteran share</th>
                  <th className="num">Veteran spend</th>
                  <th className="num">Vet leads</th>
                  <th className="num">Vet subs</th>
                  <th className="num">Vet won</th>
                  <th className="num">Cost / vet won</th>
                  <th className="num">Not {ngt.name}-earning</th>
                </tr>
              </thead>
              <tbody>
                {ngt.months.map((m) => (
                  <tr key={m.key} data-mkt-ngt-month={m.key} data-mkt-ngt-m-spend={m.split.total.spend.toFixed(2)}>
                    <td className="rep-name">
                      <b>{m.label}</b>
                      {m.partial ? (
                        <span className="note">
                          {" "}
                          · {m.since} to {m.until}
                        </span>
                      ) : null}
                    </td>
                    <td className="num">{usd(m.split.total.spend)}</td>
                    <td className="num">{pct(m.split.total.spend > 0 ? m.split.veteran.spend / m.split.total.spend : null)}</td>
                    <td className="num">{usd(m.split.veteran.spend)}</td>
                    <td className="num">{n(m.split.veteran.leads)}</td>
                    <td className="num">{n(m.split.veteran.submissions)}</td>
                    <td className="num">{n(m.split.veteran.won)}</td>
                    <td className="num">{money(m.metrics.veteran.cpw)}</td>
                    <td className="num">{usd(m.split.army.spend + m.split.unattributed.spend)}</td>
                  </tr>
                ))}
                <tr className="rep-total">
                  <td className="rep-name">
                    <b>Total</b>
                  </td>
                  <td className="num">{usd(t.total.spend)}</td>
                  <td className="num">{pct(ngt.veteranShare)}</td>
                  <td className="num">{usd(t.veteran.spend)}</td>
                  <td className="num">{n(t.veteran.leads)}</td>
                  <td className="num">{n(t.veteran.submissions)}</td>
                  <td className="num">{n(t.veteran.won)}</td>
                  <td className="num">{money(ngt.metrics.veteran.cpw)}</td>
                  <td className="num">{usd(ngt.notEarningSpend)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        }
        notes={[
          `Spend funded — every connected ad account's ad-level Meta spend from ${ngt.sinceLabel} (Meta's day, the account's timezone), month by month; the first month starts on the funder's first day, the current month runs to today. Each ad's spend is split in the proportion of its GHL leads tagged veteran, army or neither; the Veteran share is that split summed over every ad.`,
          `Veteran leads, submissions and won — GHL's own counts for contacts tagged veteran that came from a Meta ad (AD ID on the contact; an Adset ID or Campaign ID adds to the counts without spend). Cost per Veteran won = Veteran spend ÷ Veteran won. Not ${ngt.name}-earning = the Army share plus the unattributed share. Revenue is won × ${usd(ngt.value.veteran)}, never the dollar value GHL carries on the opportunity. Figures are in config/marketing-business.json; no payment details are stored anywhere.`,
        ]}
      />
    </div>
  );
}
