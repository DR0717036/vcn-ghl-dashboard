// Feature flags read from the environment at call time (owner request
// 2026-11-30). INVOICES_ENABLED gates the whole payroll / invoicing feature
// for the rep rollout: when it is not "true" the Invoices nav items, the My
// invoices section on /me and the admin Invoices page are hidden, the
// invoice, attendance and payroll routes answer 404, and the scheduled
// payroll emails do not run. Attendance itself needs no switch: it is worked
// out from the synced calls (dials per day) plus the admin overrides, so the
// history is complete whenever the flag is turned on.

import { NextResponse } from "next/server";

export function invoicesEnabled(): boolean {
  const v = process.env.INVOICES_ENABLED?.trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

/** The 404 an invoice / payroll API route answers while the feature is off. */
export function invoicesDisabled(): NextResponse {
  return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
}
