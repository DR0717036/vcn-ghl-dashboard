// Settings › Marketing targets (owner request 2026-12-17; docs/DECISIONS.md
// #110): the target cost per submission and cost per won (Veteran, Army) an
// admin sets, and the threshold in force per ad account right now: the
// target when set, else the provisional trailing-median x factor. Server
// component; admins only (the page). Reads the local cache only.

import { fmtDateTime } from "@/lib/dates";
import { businessConfig } from "@/lib/marketing/business";
import { n, usd } from "@/lib/marketing/format";
import { thresholdSet, thresholdText } from "@/lib/marketing/outcomes";
import { readTargets } from "@/lib/marketing/targets";
import TargetsForm from "./TargetsForm";

const money = (v: number | null) => (v === null ? "—" : usd(v));

export default function TargetsPanel() {
  const now = new Date();
  const targets = readTargets();
  const biz = businessConfig();
  const th = thresholdSet(now, undefined, undefined, biz, targets);
  return (
    <div className="settings-panel" data-targets-cps={targets.cps ?? ""} data-targets-cpw-vet={targets.cpwVeteran ?? ""} data-targets-cpw-army={targets.cpwArmy ?? ""}>
      <section className="card">
        <h2>Marketing targets</h2>
        <p className="note">
          The Marketing page judges every ad against these: an active ad with no submission is flagged when its spend passes {biz.thresholds.flagSpendMultiple}× the cost-per-submission threshold, the three &quot;best&quot; badges go to the cheapest submissions at or under it, and the emails and the CMO use the same thresholds. Until a target is set, the threshold is
          provisional: the median cost per submission (or per won) of the account&apos;s ads over the trailing {n(biz.thresholds.trailingDays)} days × {biz.thresholds.provisionalFactor}, and the page says &quot;provisional&quot;. The Ask AI page&apos;s CMO has a &quot;Propose targets&quot; button that works them out from the economics; enter what you decide here.
        </p>
        <TargetsForm initial={targets} />
        <p className="note">{targets.updatedAt ? `Last saved ${fmtDateTime(targets.updatedAt)}${targets.updatedBy ? ` by ${targets.updatedBy}` : ""}.` : "No target has been saved yet; every threshold below is provisional."}</p>
      </section>
      <section className="card">
        <h2>Thresholds in force by ad account</h2>
        <div className="scroll">
          <table className="rep-table mkt-table">
            <thead>
              <tr>
                <th>Ad account</th>
                <th>Cost per submission</th>
                <th>Cost per won · Veteran</th>
                <th>Cost per won · Army</th>
                <th className="num" title={`Median of the account's per-ad cost per submission over ${(th.accounts[0]?.windowText ?? `the trailing ${n(th.trailingDays)} days`)}`}>Trailing median · sub</th>
                <th className="num">Trailing median · Vet won</th>
                <th className="num">Trailing median · Army won</th>
              </tr>
            </thead>
            <tbody>
              {th.accounts.map((a) => (
                <tr key={a.masked} data-targets-account={a.masked} data-targets-cps-value={a.cps.value === null ? "" : a.cps.value.toFixed(2)} data-targets-cps-source={a.cps.source}>
                  <td className="rep-name">
                    <b>{a.label}</b> <span className="note">{a.masked}</span>
                  </td>
                  <td>{thresholdText(a.cps)}</td>
                  <td>{thresholdText(a.cpwVeteran)}</td>
                  <td>{thresholdText(a.cpwArmy)}</td>
                  <td className="num">{money(a.medians.cps)}</td>
                  <td className="num">{money(a.medians.cpwVeteran)}</td>
                  <td className="num">{money(a.medians.cpwArmy)}</td>
                </tr>
              ))}
              {th.accounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="note">
                    No ad account in the cache yet (Meta not connected or not synced).
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <p className="note">
          Trailing window: {(th.accounts[0]?.windowText ?? `the trailing ${n(th.trailingDays)} days`)}. A provisional threshold needs at least one ad with a submission (or a won of that type) in the window; an account with none has no threshold, so none of its ads can be flagged or badged until a target is set. Per-won medians use each ad&apos;s spend share for the type (the same split as the cards). Read-only against GHL and Meta.
        </p>
      </section>
    </div>
  );
}
