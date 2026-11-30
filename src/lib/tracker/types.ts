// Types and labels shared by the server-side comparison and the client-side
// drilldown. No server imports here, so the client bundle can use it.

export type ReasonKind =
  | "wrong_stage"
  | "wrong_pipeline"
  | "missing_tag"
  | "not_logged"
  | "different_owner"
  | "date_off"
  | "duplicate_log"
  | "not_in_ghl"
  | "no_event"
  | "no_opportunity"
  | "other_tab"
  | "counted_twice"
  | "unreadable_date";

export const REASON_LABELS: Record<ReasonKind, string> = {
  wrong_stage: "Wrong GHL stage",
  wrong_pipeline: "Wrong pipeline",
  missing_tag: "Missing fy27 tag",
  not_logged: "Not logged in the tracker",
  different_owner: "Different owner",
  date_off: "Date off",
  duplicate_log: "Logged twice",
  not_in_ghl: "Not found in GHL",
  no_event: "No stage-entry event",
  no_opportunity: "No opportunity",
  other_tab: "Logged on another tab",
  counted_twice: "Counted twice by the dashboard",
  unreadable_date: "Unreadable date",
};

export interface MismatchRow {
  side: "sheet_only" | "dashboard_only";
  /** Stable identity for the alert's "new since last email" logic. */
  key: string;
  userId: string;
  repName: string;
  name: string;
  /** YYYY-MM-DD: the sheet's Submission Date, or the dashboard's event day. */
  day: string | null;
  /** Sheet: the Type cell (Army / Veteran); dashboard: the counted stage, e.g. "IAU App Submitted (SS1 '27)". */
  program: string;
  /** Where it is: sheet week/slot/stage, or the opportunity's current GHL stage. */
  detail: string;
  reasonKind: ReasonKind;
  reason: string;
  contactId: string | null;
  ghlUrl: string | null;
}

export interface MatchedRow {
  name: string;
  sheetDay: string;
  dashboardDay: string;
  program: string;
  matchedBy: "phone" | "email" | "name";
}

export interface MonthCounts {
  matched: number;
  sheetOnly: number;
  dashboardOnly: number;
}

export interface RepCompare {
  userId: string;
  repName: string;
  tab: string;
  gid: string | null;
  /** Set when the tab could not be read; counts are then zero. */
  error?: string;
  /** Logged rows inside the compared months. */
  sheetRows: number;
  /** Counted submissions inside the compared months. */
  dashboardRows: number;
  matched: MatchedRow[];
  mismatches: MismatchRow[];
  /** Per calendar month (YYYY-MM), the two compared months. */
  months: Record<string, MonthCounts>;
  unreadableDates: number;
}
