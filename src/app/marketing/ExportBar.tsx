// The export buttons (owner request 2026-12-16; docs/DECISIONS.md #108): the
// Marketing report PDF for the page's current range, and the NGT section for
// one chosen month. Plain GET forms to the admin-only PDF routes; the PDFs are
// drawn on the server. Server component.

import type { MonthWindow } from "@/lib/marketing/split";

export default function ExportBar({ rangeKey, from, to, months, funderName }: { rangeKey: string; from?: string; to?: string; months: MonthWindow[]; funderName: string }) {
  const latest = months[months.length - 1];
  return (
    <div className="mkt-export" data-mkt-export>
      <form method="get" action="/api/admin/marketing/pdf" target="_blank" className="mkt-export-form">
        <input type="hidden" name="range" value={rangeKey} />
        {rangeKey === "custom" && from ? <input type="hidden" name="from" value={from} /> : null}
        {rangeKey === "custom" && to ? <input type="hidden" name="to" value={to} /> : null}
        <button type="submit" className="btn btn-secondary">
          Export PDF
        </button>
        <span className="note">this range: account cards, active ads, enrollments by ad, {funderName}</span>
      </form>
      <form method="get" action="/api/admin/marketing/ngt-pdf" target="_blank" className="mkt-export-form">
        <label className="note" htmlFor="mkt-ngt-month">
          {funderName} monthly PDF
        </label>
        <select id="mkt-ngt-month" name="month" defaultValue={latest?.key} className="mkt-select">
          {[...months].reverse().map((m) => (
            <option key={m.key} value={m.key}>
              {m.label}
              {m.partial ? ` (${m.since} to ${m.until})` : ""}
            </option>
          ))}
        </select>
        <button type="submit" className="btn btn-secondary">
          Export {funderName} monthly PDF
        </button>
      </form>
    </div>
  );
}
