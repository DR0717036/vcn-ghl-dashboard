// Settings › Marketing targets (owner request 2026-12-17; docs/DECISIONS.md
// #110, #116): the target cost per submission and cost per won (Veteran,
// Army) an admin sets, and the threshold in force right now — one set for
// every ad account: the target when set, else the provisional trailing
// median × factor over every account's ads, a cost-per-won one capped at the
// revenue per won minus the rep commission. Server component; admins only
// (the page). Reads the local cache only.

import { fmtDateTime } from "@/lib/dates";
import { businessConfig } from "@/lib/marketing/business";
import { n, usd } from "@/lib/marketing/format";
import { thresholdSet, thresholdText } from "@/lib/marketing/outcomes";
import { readTargets } from "@/lib/marketing/targets";
import type { Threshold } from "@/lib/marketing/rules";
import TargetsForm from "./TargetsForm";

const money = (v: number | null) => (v === null ? "—" : usd(v));

export default function TargetsPanel() {
  const now = new Date();
  const targets = readTargets();
  const biz = businessConfig();
  const th = thresholdSet(now, undefined, undefined, biz, targets);
  const rows: { label: string; th: Threshold; median: number | null; sample: number; cap: number | null }[] = [
    { label: "Cost per submission", th: th.cps, median: th.medians.cps, sample: th.samples.cps, cap: null },
    { label: "Cost per won · Veteran", th: th.cpwVeteran, median: th.medians.cpwVeteran, sample: th.samples.cpwVeteran, cap: th.caps.veteran },
    { label: "Cost per won · Army", th: th.cpwArmy, median: th.medians.cpwArmy, sample: th.samples.cpwArmy, cap: th.caps.army },
  ];
  return (
    <div className="settings-panel" data-targets-cps={targets.cps ?? ""} data-targets-cpw-vet={targets.cpwVeteran ?? ""} data-targets-cpw-army={targets.cpwArmy ?? ""}>
      <section className="card">
        <h2>Marketing targets</h2>
        <p className="note">
          The Marketing page judges every ad against these, one set for every ad account: an active ad with no submission is flagged when its spend passes {biz.thresholds.flagSpendMultiple}× the cost-per-submission threshold, and the three
          &quot;best&quot; badges go to the cheapest trailing {n(biz.thresholds.trailingDays)}-day costs per won at or under the cost-per-won threshold for the ad&apos;s majority lead type (Veteran or Army). Until a target is set, a threshold is
          provisional: the median per-ad cost over every account&apos;s ads in the trailing {n(biz.thresholds.trailingDays)} days × {biz.thresholds.provisionalFactor}; a provisional cost per won is capped at the revenue per won minus the{" "}
          {usd(biz.economics.repCommissionPerWon)} rep commission ({usd(th.caps.veteran)} Veteran, {usd(th.caps.army)} Army), so an ad that loses money is never &quot;under threshold&quot;. A target you enter here overrides the provisional value and is never capped.
        </p>
        <TargetsForm initial={targets} />
        <p className="note">{targets.updatedAt ? `Last saved ${fmtDateTime(targets.updatedAt)}${targets.updatedBy ? ` by ${targets.updatedBy}` : ""}.` : "No target has been saved yet; every threshold below is provisional."}</p>
      </section>
      <section className="card">
        <h2>Thresholds in force</h2>
        <div className="scroll">
          <table className="rep-table mkt-table">
            <thead>
              <tr>
                <th>Threshold</th>
                <th>In force</th>
                <th className="num" title={`Median of the per-ad cost over ${th.windowText}, every ad account`}>Trailing median</th>
                <th className="num">Ads behind it</th>
                <th className="num" title="Revenue per won minus the rep commission; a provisional cost-per-won threshold never exceeds it">Cap</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} data-targets-row={r.label} data-targets-value={r.th.value === null ? "" : r.th.value.toFixed(2)} data-targets-source={r.th.source} data-targets-capped={r.th.capped ? 1 : 0}>
                  <td className="rep-name">
                    <b>{r.label}</b>
                  </td>
                  <td>
                    {thresholdText(r.th)}
                    {r.th.capped ? <span className="pill pill-info mkt-badge">capped</span> : null}
                  </td>
                  <td className="num">{money(r.median)}</td>
                  <td className="num">{n(r.sample)}</td>
                  <td className="num">{r.cap === null ? "—" : usd(r.cap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note">
          Trailing window: {th.windowText}. A provisional threshold needs at least one ad with a submission (or a won of that type) in the window; otherwise there is no threshold and the page gives no verdict on that measure. Per ad, a type&apos;s cost per won
          is the type&apos;s share of the ad&apos;s spend (by its own leads) over its wons of that type.
        </p>
      </section>
    </div>
  );
}
