// A CMO answer as a PDF (docs/DECISIONS.md #109): the question, the answer
// laid out from its Markdown (headings, paragraphs, bullets, numbered items,
// simple tables), the range and the model, drawn by src/lib/pdf/doc.ts in
// the dark or the white print theme. No browser, no dependency.

import { LETTER_PORTRAIT } from "@/lib/pdf/core";
import { Doc, table, type Col, type PdfTheme } from "@/lib/pdf/doc";
import { parseMarkdown, plainText } from "./markdown";

export interface CmoPdfInput {
  title: string;
  question: string;
  answer: string;
  rangeText: string;
  model: string;
  generatedAt: string;
  metaAsOf: string | null;
  theme: PdfTheme;
}

export function renderCmoPdf(input: CmoPdfInput): Buffer {
  const d = new Doc(LETTER_PORTRAIT, { title: `VCN · CMO · ${input.title}`.slice(0, 90), right: `${input.rangeText} · generated ${input.generatedAt}` }, input.theme);
  d.kicker("CMO mode · recommend-only · nothing here was changed in Meta or GHL");
  d.title(input.title.slice(0, 120), 15);
  d.para(`Asked: ${plainText(input.question).replace(/\s+/g, " ").slice(0, 1200)}`, 9, d.t.body);
  d.para(`Range ${input.rangeText} · Meta data as of ${input.metaAsOf ?? "no sync yet"} · model ${input.model}`, 7.5, d.t.muted);
  d.y -= 4;
  const blocks = parseMarkdown(input.answer);
  const bullet = (text: string, marker: string) => {
    d.ensure(14);
    d.page.text(d.left + 6, d.y, marker, 9, d.t.yellow, { bold: true });
    d.para(plainText(text), 9, d.t.body, d.width - 22, d.left + 22);
  };
  for (const b of blocks) {
    switch (b.kind) {
      case "heading": {
        const size = b.level <= 1 ? 14 : b.level === 2 ? 12 : 10.5;
        d.y -= 4;
        d.ensure(size + 30);
        d.page.text(d.left, d.y, plainText(b.text), size, b.level >= 3 ? d.t.blue : d.t.ink, { bold: true, maxWidth: d.width });
        d.y -= size + 7;
        break;
      }
      case "para":
        d.para(plainText(b.text), 9, d.t.body);
        break;
      case "bullets":
        b.items.forEach((it) => bullet(it, "•"));
        d.y -= 2;
        break;
      case "numbered":
        b.items.forEach((it, i) => bullet(it, `${i + 1}.`));
        d.y -= 2;
        break;
      case "rule":
        d.ensure(10);
        d.page.line(d.left, d.y - 2, d.right, d.y - 2, d.t.border, 0.5);
        d.y -= 10;
        break;
      case "table": {
        const ncol = Math.max(1, b.head.length);
        const first = Math.min(d.width * 0.4, Math.max(120, d.width / ncol));
        const rest = ncol > 1 ? (d.width - first) / (ncol - 1) : 0;
        const cols: Col[] = b.head.map((h, i) => ({ label: plainText(h), w: i === 0 ? first : rest, align: i === 0 ? "left" : "right" }));
        const rows = b.rows.map((r) => ({ cells: cols.map((_, i) => plainText(r[i] ?? "")) }));
        table(d, d.left, cols, rows, { fontSize: 8, rowH: 13, emptyText: "" });
        break;
      }
    }
  }
  d.y -= 6;
  d.para("The CMO is recommend-only: it reads the same figures the Marketing page shows and cannot change anything in Meta or Go High Level. Every figure above comes from the dashboard's data for the range; revenue is won x the dollars VCN earns per won by lead type.", 7.5, d.t.muted);
  return d.finish();
}
