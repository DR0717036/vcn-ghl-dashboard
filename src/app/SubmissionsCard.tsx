// Program Submissions (combined): CA 101 submitted + IAU App Submitted for the
// selected semester (the config default; the Semester dropdown above the Veteran
// cards switches it), per rep and team total. Carries the combined weekly rep goal, the only
// submissions goal. Same card anatomy as every other KPI card; the rep table
// is the card body.
//
// Round 6: per-rep goals (each rep's own rate), plus month-to-date columns
// to the right of Status: Monthly quota, Won (MTD), and Est. commission
// under the rep's plan. Those three are always the current calendar month,
// whatever range is selected. Clicking a row opens its drilldown.

import { isWonBased, planFor, type CommissionReport, type RepMtd } from "@/lib/commission";
import { hasRepGoals, repGoalStatus } from "@/lib/goals";
import { fmtUsd } from "@/lib/milestones";
import { salesReps } from "@/lib/reps";
import type { SubmissionRow, SubmissionsResult } from "@/lib/submissions";
import { REP_COLUMNS, RepDrilldownRow, type DrilldownSpec } from "./Drilldown";
import { GoalPill, GoalText, StatusPill } from "./GoalLine";
import KpiShell, { Delta } from "./KpiShell";
import GroupedBarChart from "./charts/GroupedBarChart";
import { programColors } from "@/lib/design";

const n = (v: number) => v.toLocaleString("en-US");
const DASH = "—";

export default function SubmissionsCard({
  s,
  c,
  rangeQuery,
  rangeLabel,
  className = "",
}: {
  s: SubmissionsResult;
  c: CommissionReport;
  rangeQuery: string;
  rangeLabel: string;
  className?: string;
}) {
  const unavailable = s.value === null;
  const g = s.goal;
  const repGoalCol = hasRepGoals(g);
  const notes = [...s.notes, ...c.notes];
  if (g) notes.push(`Goal basis — ${g.basis}; each rep is judged against their own goal, the team total against the sum. A manager carries no submissions goal or monthly quota (shown as "no goal" / "no quota"); their submissions still count in every total.`);
  if (s.unmatchedReps.length > 0) notes.push(`Unmatched reps — not found among GHL users (check the userId in config/sales-reps.json): ${s.unmatchedReps.map((r) => r.name).join(", ")}.`);

  const quotaTitle = `Month-to-date combined submissions over the monthly quota. Always the current calendar month (${c.monthLabel}), whatever range is selected.`;
  const mtdOf = (r: SubmissionRow): RepMtd | undefined => (r.userId ? c.reps[r.userId] : undefined);

  const rowSpec = (r: SubmissionRow, user: string): DrilldownSpec => {
    const mtd = mtdOf(r);
    const rep = salesReps.find((x) => x.userId === r.userId);
    const plan = rep ? planFor(rep) : null;
    const facts = mtd
      ? [
          { label: "Monthly quota", value: mtd.quotaFull > 0 ? `${n(mtd.submissionsMtd)}/${n(mtd.monthlyQuota)}` : `${n(mtd.submissionsMtd)} · ${mtd.quotaNote ?? "no quota"}`, title: quotaTitle },
          { label: "Won (MTD)", value: n(mtd.wonMtd), title: `Won opportunities credited this month (${c.monthLabel}).` },
          { label: `Est. commission (${rangeLabel})`, value: `${mtd.commission.amount === null ? DASH : fmtUsd(mtd.commission.amount)} · ${mtd.commission.label}`, title: "Commission on the events inside the selected date range." },
          { label: "Est. commission (month to date)", value: `${mtd.commissionMtd.amount === null ? DASH : fmtUsd(mtd.commissionMtd.amount)} · ${mtd.commissionMtd.label}`, title: `Commission on this calendar month's events so far (${c.monthLabel}).` },
        ]
      : [{ label: "Won (MTD)", value: n(c.othersWon), title: `Won opportunities this month credited to users who are not sales reps (${c.monthLabel}).` }];
    const wonBased = !rep || isWonBased(plan);
    return {
      query: `kind=rep&user=${encodeURIComponent(user)}&${rangeQuery}`,
      title: `${r.name} · ${n(r.total)} ${r.total === 1 ? "submission" : "submissions"}`,
      subtitle: `Program Submissions (combined) · CA 101 ${n(r.ca101)} · IAU App ${n(r.iauAll)}${r.iauAll !== r.iau ? ` (${s.semester.short} ${n(r.iau)})` : ""} · ${rangeLabel}`,
      expected: r.total,
      facts,
      columns: REP_COLUMNS,
      wonTable: wonBased ? { title: `Won opportunities counted this month (${c.monthLabel})`, expected: mtd ? mtd.wonMtd : c.othersWon } : undefined,
      notes: [
        "Rows — one contact reaching one stage: CA 101 submitted (Army CA) or IAU App Submitted for any semester (Veteran G.I. Bill); a contact that reached both appears twice, once per stage, which is how the combined count works.",
        "Credit — the opportunity owner at the time of the event.",
        ...c.notes,
      ],
      csvName: `${r.name} submissions ${rangeLabel}`,
    };
  };

  // data-* hooks: tests/reconcile.test.mjs reads these cells and compares them with the rep's own page.
  const numCells = (r: SubmissionRow) => (
    <>
      <td className="num">{n(r.ca101)}</td>
      <td className="num">
        {n(r.iau)}
        {r.iauAll !== r.iau ? <span className="plan-label">+{n(r.iauAll - r.iau)} other sem.</span> : null}
      </td>
      <td className="num combined" data-user={r.userId ?? "others"} data-ca101={r.ca101} data-iau-all={r.iauAll} data-combined={r.total}>
        {n(r.total)}
      </td>
    </>
  );
  const mtdCells = (r: SubmissionRow) => {
    const mtd = mtdOf(r);
    if (!mtd) {
      return (
        <>
          <td className="num note">{DASH}</td>
          <td className="num">{n(c.othersWon)}</td>
          <td className="num note">{DASH}</td>
        </>
      );
    }
    return (
      <>
        <td className={`num quota quota-${mtd.quotaStatus}`} title={mtd.quotaFull > 0 ? quotaTitle : `${quotaTitle} This rep carries no monthly quota.`}>
          {mtd.quotaFull > 0 ? (
            <>
              {n(mtd.submissionsMtd)}/{n(mtd.monthlyQuota)}
            </>
          ) : (
            <>
              {n(mtd.submissionsMtd)}
              <span className="plan-label">{mtd.quotaNote ?? "no quota"}</span>
            </>
          )}
        </td>
        <td className="num" title={`Won opportunities credited this month (${c.monthLabel}).`}>
          {n(mtd.wonMtd)}
        </td>
        <td className="num commission" title={`${mtd.commission.label} · ${rangeLabel}. Plan: ${mtd.planKey}.`} data-user={r.userId ?? "others"} data-commission={mtd.commission.amount ?? ""}>
          {mtd.commission.amount === null ? DASH : fmtUsd(mtd.commission.amount)}
          <span className="plan-label">{mtd.commission.label}</span>
        </td>
      </>
    );
  };

  const table = !unavailable ? (
    <>
      <div className="scroll kpi-body">
        <table className="stat-breakdown rep-table rep-table-wide">
          <colgroup>
            <col className="col-name" />
            <col className="col-num" />
            <col className="col-num" />
            <col className="col-num" />
            {repGoalCol ? <col className="col-goal" /> : null}
            {repGoalCol ? <col className="col-status" /> : null}
            <col className="col-quota" />
            <col className="col-won" />
            <col className="col-commission" />
          </colgroup>
          <thead>
            <tr>
              <th>Sales rep</th>
              <th className="num">CA 101</th>
              <th className="num">IAU App ({s.semester.short})</th>
              <th className="num combined" title="CA 101 + IAU App for every semester: the same list the rep dashboard, the quota and commission count.">
                Combined
              </th>
              {repGoalCol ? <th className="num">Rep goal</th> : null}
              {repGoalCol ? <th className="status">Status</th> : null}
              <th className="num" title={quotaTitle}>
                Monthly quota
              </th>
              <th className="num">Won (MTD)</th>
              <th className="num" title={c.planSummary}>
                Est. commission (selected range)
              </th>
            </tr>
          </thead>
          <tbody>
            {s.rows.map((r) => {
              const rg = repGoalCol && r.userId ? g.perRep[r.userId] : undefined;
              return (
                <RepDrilldownRow key={r.userId ?? r.name} spec={rowSpec(r, r.userId ?? "others")}>
                  <td className="rep-name">{r.name}</td>
                  {numCells(r)}
                  {repGoalCol ? (
                    <td className="num">
                      {rg ? `${Math.round(rg.full)}${g.partial && !g.snapshot && Math.round(rg.scaled) !== Math.round(rg.full) ? ` (${Math.round(rg.scaled)} by now)` : ""}` : DASH}
                    </td>
                  ) : null}
                  {repGoalCol ? <td className="status">{r.userId ? rg ? <StatusPill status={repGoalStatus(r.total, g, r.userId)} /> : <span className="note">no goal</span> : null}</td> : null}
                  {mtdCells(r)}
                </RepDrilldownRow>
              );
            })}
            {s.others ? (
              <RepDrilldownRow spec={rowSpec(s.others, "others")}>
                <td className="note">{s.others.name}</td>
                {numCells(s.others)}
                {repGoalCol ? <td className="num note">{DASH}</td> : null}
                {repGoalCol ? <td className="status note">not a rep</td> : null}
                {mtdCells(s.others)}
              </RepDrilldownRow>
            ) : null}
            <tr className="rep-total">
              <td className="rep-name">Team total</td>
              <td className="num">{n(s.ca101)}</td>
              <td className="num">
                {n(s.iau)}
                {s.iauAll !== s.iau ? <span className="plan-label">+{n(s.iauAll - s.iau)} other sem.</span> : null}
              </td>
              <td className="num combined">{n(s.value ?? 0)}</td>
              {repGoalCol ? <td className="num">{Math.round(g.full)}</td> : null}
              {repGoalCol ? (
                <td className="status">
                  <GoalPill goal={g} value={s.value} />
                </td>
              ) : null}
              <td className="num">{DASH}</td>
              <td className="num">{n(c.totalWon)}</td>
              <td className="num commission">
                {fmtUsd(c.totalCommission)}
                <span className="plan-label">Total est. commission · {rangeLabel}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="rep-commission-total">
        <div>
          <div className="note">Total est. commission · {rangeLabel}</div>
          <div className="stat-value">{fmtUsd(c.totalCommission)}</div>
        </div>
        <div className="note rep-commission-note">Estimated from dashboard counts; the official commission calculation is done outside this dashboard.</div>
      </div>
    </>
  ) : null;

  return (
    <KpiShell
      id={s.key}
      className={`kpi-title-xl ${className}`.trim()}
      title={s.title}
      subtitle={`CA 101 submitted (Army CA) + ${s.iauLabel} (Veteran G.I. Bill) · reached during period · team total`}
      value={
        unavailable ? (
          <>
            <div className="stat-value unavailable">unavailable</div>
            {s.unavailableReason ? <div className="note kpi-reason">{s.unavailableReason}</div> : null}
          </>
        ) : (
          <div className="stat-pair">
            <div>
              <div className="stat-value">{n(s.value ?? 0)}</div>
              <div className="note">Contacts</div>
            </div>
            <div>
              <div className="stat-value">{fmtUsd(s.oppValue)}</div>
              <div className="note">Opportunity Value{s.oppValueMissing > 0 ? ` (${n(s.oppValueMissing)} missing)` : ""}</div>
            </div>
          </div>
        )
      }
      pill={<GoalPill goal={g} value={s.value} />}
      goalLine={<GoalText goal={g} value={s.value} />}
      badges={s.partialHistory ? <span className="pill pill-warn">partial history</span> : null}
      deltaLine={<Delta value={s.value} prev={s.prev} reason={s.prevUnavailableReason} />}
      chart={
        unavailable ? null : (
          <GroupedBarChart
            height={220}
            legend={[
              { label: "CA 101 (Army CA)", color: programColors.army },
              { label: `IAU App ${s.semester.short} (Veteran)`, color: programColors.veteran },
            ]}
            groups={s.rows.map((r) => ({
              label: r.name,
              bars: [
                { label: "CA 101", value: r.ca101, color: programColors.army },
                { label: `IAU App (${s.semester.short})`, value: r.iau, color: programColors.veteran },
              ],
              tick: repGoalCol && r.userId && g.perRep[r.userId] ? g.perRep[r.userId].scaled : null,
              tickLabel: "goal by now",
            }))}
          />
        )
      }
      body={table}
      notes={notes}
    />
  );
}
