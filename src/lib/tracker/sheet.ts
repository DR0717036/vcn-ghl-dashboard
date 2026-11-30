// Reads the published Google Sheets tracker (read-only; no Google account or
// API key is needed because the sheet is published to the web). The pubhtml
// page lists every tab with its gid; each tab is then read as CSV from
// …/pub?gid=<gid>&single=true&output=csv. Nothing is ever written to the sheet.
//
// Tab layout (owner description 2026-11-30): title rows, then repeating
// weekly blocks headed "WEEK N · <start> – <end>", each with a header row
// ("Slot #", "First Name", …) and 15 slot rows, then a "Week N Totals" row.
// A row is a logged submission when First Name, Last Name and Submission
// Date are filled; empty slots and totals rows are skipped.

export interface SheetTab {
  name: string;
  gid: string;
}

export interface SheetRow {
  tab: string;
  week: string;
  slot: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  referringTag: string;
  /** "Army" / "Veteran" as written, or whatever else the cell holds. */
  type: string;
  /** The Submission Date cell as written. */
  dateText: string;
  /** YYYY-MM-DD when the cell could be read as a date, else null. */
  day: string | null;
  semester: string;
  fiscalYear: string;
  program: string;
  stage: string;
  notes: string;
  commission: string;
  wonDate: string;
  startDate: string;
  submissionId: string;
  paid: string;
}

export interface ParsedTab {
  rows: SheetRow[];
  weeks: number;
  /** Logged rows whose Submission Date could not be read as a date. */
  unreadableDates: number;
  headerFound: boolean;
}

const FETCH_TIMEOUT_MS = 45_000;

async function getText(url: string): Promise<string> {
  const res = await fetch(url, { redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { Accept: "text/csv,text/html,*/*" } });
  if (!res.ok) throw new Error(`Google answered ${res.status} for ${url.replace(/\?.*$/, "")}`);
  return res.text();
}

/** Decode the JavaScript string escapes Google uses in the pubhtml tab list (\/, \x3d, &). */
function jsUnescape(s: string): string {
  return s
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(.)/g, "$1");
}

/** Every tab of the published document with its gid, in sheet order. */
export async function discoverTabs(publishedUrl: string): Promise<SheetTab[]> {
  const html = await getText(publishedUrl);
  const out: SheetTab[] = [];
  const re = /items\.push\(\{name: "((?:[^"\\]|\\.)*)", pageUrl: "(?:[^"\\]|\\.)*", gid: "(\d+)"/g;
  for (let m = re.exec(html); m; m = re.exec(html)) out.push({ name: jsUnescape(m[1]).trim(), gid: m[2] });
  if (out.length === 0) {
    // Fallback: the tab buttons at the bottom of the page.
    const re2 = /<li id="sheet-button-(\d+)"[^>]*><a[^>]*>([^<]*)<\/a>/g;
    for (let m = re2.exec(html); m; m = re2.exec(html)) out.push({ name: m[2].trim(), gid: m[1] });
  }
  if (out.length === 0) throw new Error("the published page lists no tabs (is the document still published to the web?)");
  return out;
}

/** The CSV address of one tab of a published document. */
export function csvUrl(publishedUrl: string, gid: string): string {
  const base = publishedUrl.replace(/\/pubhtml.*$/, "/pub").replace(/\/pub\?.*$/, "/pub");
  return `${base}?gid=${encodeURIComponent(gid)}&single=true&output=csv`;
}

export async function fetchTabCsv(publishedUrl: string, gid: string): Promise<string> {
  return getText(csvUrl(publishedUrl, gid));
}

/** RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

/** "11/5/2026", "11/5/26", "2026-11-05" or "Nov 5, 2026" → "2026-11-05"; null when unreadable. */
export function parseSheetDay(text: string): string | null {
  const s = text.trim();
  if (!s) return null;
  let y: number;
  let m: number;
  let d: number;
  let r: RegExpMatchArray | null;
  if ((r = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?!\d)/))) {
    m = Number(r[1]);
    d = Number(r[2]);
    y = Number(r[3]);
    if (y < 100) y += 2000;
  } else if ((r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) {
    y = Number(r[1]);
    m = Number(r[2]);
    d = Number(r[3]);
  } else if ((r = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/))) {
    m = MONTHS[r[1].slice(0, 4).toLowerCase()] ?? MONTHS[r[1].slice(0, 3).toLowerCase()] ?? 0;
    d = Number(r[2]);
    y = Number(r[3]);
  } else return null;
  if (!m || m > 12 || !d || d > 31 || y < 2000 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const HEADER_KEYS: Record<string, keyof SheetRow> = {
  "slot #": "slot",
  "first name": "firstName",
  "last name": "lastName",
  email: "email",
  phone: "phone",
  "referring tag": "referringTag",
  type: "type",
  "submission date": "dateText",
  "semester (veteran)": "semester",
  "fiscal year (army)": "fiscalYear",
  "program / certification": "program",
  "pipeline stage": "stage",
  notes: "notes",
  "commission ($)": "commission",
  "enrolled/won date": "wonDate",
  "start date": "startDate",
  "submission id": "submissionId",
  "commission paid": "paid",
};

/** The logged submissions on one tab (see the header comment for the rule). */
export function parseTab(tabName: string, csv: string): ParsedTab {
  const rows = parseCsv(csv);
  const out: SheetRow[] = [];
  let header: (keyof SheetRow | null)[] | null = null;
  let week = "";
  let weeks = 0;
  let unreadableDates = 0;
  for (const r of rows) {
    const first = (r[0] ?? "").trim();
    if (/^WEEK\s+\d+/i.test(first)) {
      week = first.replace(/\s+/g, " ");
      weeks++;
      continue;
    }
    if (first.toLowerCase() === "slot #") {
      header = r.map((h) => HEADER_KEYS[h.trim().toLowerCase()] ?? null);
      continue;
    }
    if (!header || /totals/i.test(first)) continue;
    const row: SheetRow = {
      tab: tabName,
      week,
      slot: "",
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      referringTag: "",
      type: "",
      dateText: "",
      day: null,
      semester: "",
      fiscalYear: "",
      program: "",
      stage: "",
      notes: "",
      commission: "",
      wonDate: "",
      startDate: "",
      submissionId: "",
      paid: "",
    };
    header.forEach((k, i) => {
      if (k && k !== "day") row[k] = (r[i] ?? "").trim();
    });
    if (!row.firstName || !row.lastName || !row.dateText) continue;
    row.day = parseSheetDay(row.dateText);
    if (!row.day) unreadableDates++;
    out.push(row);
  }
  return { rows: out, weeks, unreadableDates, headerFound: header !== null };
}
