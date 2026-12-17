// A themed multi-page document on top of src/lib/pdf/core.ts, shared by the
// Marketing exports and the CMO answer PDF (owner requests 2026-12-16;
// docs/DECISIONS.md #108 and #109). Two palettes: "dark" (the dashboard's
// navy theme, tokens.css) and "light" (white page, dark text, for printing).
// Every page gets the same header strip and a page number at the end; a
// table breaks across pages and repeats its header. No dependency.

import { assemblePdf, PdfPage, rgb, textWidth, type Align, type PageSize, type RGB } from "@/lib/pdf/core";

export type PdfTheme = "dark" | "light";

export interface Palette {
  page: RGB;
  card: RGB;
  cardRaised: RGB;
  border: RGB;
  ink: RGB;
  body: RGB;
  secondary: RGB;
  muted: RGB;
  /** Kickers and the header rule: the brand yellow on dark, a darker gold on white so it stays legible. */
  yellow: RGB;
  blue: RGB;
  good: RGB;
  warn: RGB;
  bad: RGB;
  onAccent: RGB;
}

export const PALETTES: Record<PdfTheme, Palette> = {
  dark: {
    page: rgb("#071426"),
    card: rgb("#0c1d33"),
    cardRaised: rgb("#13263d"),
    border: rgb("#223750"),
    ink: rgb("#ffffff"),
    body: rgb("#c6cfda"),
    secondary: rgb("#a7b3c2"),
    muted: rgb("#8b98a9"),
    yellow: rgb("#ffd51f"),
    blue: rgb("#7fb0ff"),
    good: rgb("#3ccf7a"),
    warn: rgb("#ffc83d"),
    bad: rgb("#ff6b6b"),
    onAccent: rgb("#0b1119"),
  },
  light: {
    page: rgb("#ffffff"),
    card: rgb("#f4f7fb"),
    cardRaised: rgb("#e4eaf1"),
    border: rgb("#c3cfdd"),
    ink: rgb("#0b1119"),
    body: rgb("#1f2a37"),
    secondary: rgb("#46556a"),
    muted: rgb("#6b7a8f"),
    yellow: rgb("#a88900"),
    blue: rgb("#1c5cab"),
    good: rgb("#1f8f52"),
    warn: rgb("#b07a00"),
    bad: rgb("#c93b3b"),
    onAccent: rgb("#ffffff"),
  },
};

/** "dark" or "light" from a query value, else the fallback. */
export function pdfTheme(v: string | null | undefined, fallback: PdfTheme): PdfTheme {
  return v === "dark" || v === "light" ? v : fallback;
}

export const THEME_LABELS: Record<PdfTheme, string> = { dark: "Dark (screen)", light: "White (print)" };

/** Pages, a cursor and page breaks; every page gets the same header strip and a page number at the end. */
export class Doc {
  pages: PdfPage[] = [];
  page!: PdfPage;
  y = 0;
  readonly margin = 36;
  readonly t: Palette;
  constructor(
    readonly size: PageSize,
    private readonly header: { title: string; right: string },
    theme: PdfTheme = "dark",
  ) {
    this.t = PALETTES[theme];
    this.newPage();
  }
  get left() {
    return this.margin;
  }
  get right() {
    return this.size.w - this.margin;
  }
  get width() {
    return this.size.w - 2 * this.margin;
  }
  newPage(): void {
    const p = new PdfPage(this.size);
    p.fill(0, 0, this.size.w, this.size.h, this.t.page);
    p.fill(0, this.size.h - 34, this.size.w, 34, this.t.card);
    p.fill(0, this.size.h - 34, this.size.w, 1.2, this.t.yellow);
    p.text(this.margin, this.size.h - 22, this.header.title, 10, this.t.ink, { bold: true });
    p.text(this.size.w - this.margin, this.size.h - 22, this.header.right, 8.5, this.t.muted, { align: "right" });
    this.pages.push(p);
    this.page = p;
    this.y = this.size.h - 34 - 22;
  }
  /** Start a new page unless `h` points still fit above the bottom margin. */
  ensure(h: number): void {
    if (this.y - h < this.margin + 14) this.newPage();
  }
  finish(): Buffer {
    this.pages.forEach((p, i) => p.text(this.size.w / 2, this.margin / 2 + 2, `Page ${i + 1} of ${this.pages.length}`, 8, this.t.muted, { align: "center" }));
    return assemblePdf(this.pages, this.size);
  }
  kicker(text: string): void {
    this.ensure(90);
    this.page.text(this.left, this.y, text.toUpperCase(), 8, this.t.yellow, { bold: true });
    this.y -= 14;
  }
  title(text: string, size = 15): void {
    this.ensure(size + 10);
    this.page.text(this.left, this.y, text, size, this.t.ink, { bold: true });
    this.y -= size + 6;
  }
  /** Word-wrapped text; `x` and `width` let a caller indent (bullets). */
  para(text: string, size = 8.5, color: RGB = this.t.secondary, width = this.width, x = this.left, bold = false): void {
    const words = text.split(" ");
    let line = "";
    const flush = () => {
      this.ensure(size + 4);
      this.page.text(x, this.y, line, size, color, { bold });
      this.y -= size + 3.5;
      line = "";
    };
    for (const w of words) {
      const cand = line ? `${line} ${w}` : w;
      if (textWidth(cand, size) * (bold ? 1.06 : 1) > width && line) flush();
      line = line ? `${line} ${w}` : w;
    }
    if (line) flush();
    this.y -= 3;
  }
}

export interface Col {
  label: string;
  w: number;
  align?: Align;
}

/** A table that breaks across pages and repeats its header; `rows` are strings, a row may carry a color and bold flag. */
export function table(d: Doc, x: number, cols: Col[], rows: { cells: string[]; color?: RGB; bold?: boolean; marker?: RGB }[], opts: { fontSize?: number; rowH?: number; totalRow?: string[]; emptyText?: string } = {}): void {
  const fs = opts.fontSize ?? 8;
  const rowH = opts.rowH ?? 13;
  const width = cols.reduce((s, c) => s + c.w, 0);
  const header = () => {
    d.ensure(rowH + 6);
    d.page.fill(x, d.y - 4, width, rowH + 2, d.t.cardRaised);
    let cx = x + 4;
    for (const c of cols) {
      d.page.text(c.align === "right" ? cx + c.w - 8 : cx, d.y, c.label, fs - 0.5, d.t.secondary, { bold: true, align: c.align === "right" ? "right" : "left", maxWidth: c.w - 8 });
      cx += c.w;
    }
    d.y -= rowH + 4;
  };
  header();
  const draw = (cells: string[], color: RGB, bold: boolean, marker?: RGB) => {
    if (d.y - rowH < d.margin + 14) {
      d.newPage();
      header();
    }
    if (marker) d.page.fill(x, d.y - 3.5, 2.5, rowH - 1, marker);
    let cx = x + 4;
    cells.forEach((cell, i) => {
      const c = cols[i];
      if (!c) return;
      d.page.text(c.align === "right" ? cx + c.w - 8 : cx, d.y, cell, fs, color, { bold, align: c.align === "right" ? "right" : "left", maxWidth: c.w - 8 });
      cx += c.w;
    });
    d.page.line(x, d.y - 4, x + width, d.y - 4, d.t.border, 0.4);
    d.y -= rowH;
  };
  if (rows.length === 0) draw([opts.emptyText ?? "No rows in this range.", ...cols.slice(1).map(() => "")], d.t.muted, false);
  for (const r of rows) draw(r.cells, r.color ?? d.t.body, r.bold ?? false, r.marker);
  if (opts.totalRow) draw(opts.totalRow, d.t.ink, true);
  d.y -= 6;
}
