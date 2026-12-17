// A small Markdown reader for the CMO's answers (docs/DECISIONS.md #109),
// pure and import-free so the chat (client), the answer PDF (server) and
// tests/cmo.test.mjs share it. Understands what the system prompt asks the
// model to write: ## headings, paragraphs, - bullets, 1. numbered items,
// | tables |, --- rules, and **bold** inside a line. Anything else is a
// paragraph. Nothing here is HTML: the renderers escape the text.

export type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "para"; text: string }
  | { kind: "bullets"; items: string[] }
  | { kind: "numbered"; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "rule" };

export interface Span {
  text: string;
  bold: boolean;
}

const splitRow = (l: string): string[] =>
  l
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

const isDivider = (l: string): boolean => /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l.trim());

export function parseMarkdown(text: string): Block[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: Block[] = [];
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) out.push({ kind: "para", text: para.join(" ").trim() });
    para = [];
  };
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const l = raw.trim();
    if (!l) {
      flushPara();
      continue;
    }
    const h = l.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flushPara();
      out.push({ kind: "heading", level: h[1].length, text: h[2].replace(/\s#+$/, "").trim() });
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(l)) {
      flushPara();
      out.push({ kind: "rule" });
      continue;
    }
    if (l.startsWith("|") && i + 1 < lines.length && isDivider(lines[i + 1])) {
      flushPara();
      const head = splitRow(l);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      i -= 1;
      out.push({ kind: "table", head, rows });
      continue;
    }
    const b = l.match(/^[-*•]\s+(.*)$/);
    if (b) {
      flushPara();
      const items = [b[1].trim()];
      while (i + 1 < lines.length) {
        const nx = lines[i + 1];
        const nb = nx.trim().match(/^[-*•]\s+(.*)$/);
        if (nb) {
          items.push(nb[1].trim());
          i += 1;
        } else if (/^\s{2,}\S/.test(nx) && !/^\s*\d+[.)]\s/.test(nx)) {
          items[items.length - 1] += ` ${nx.trim()}`;
          i += 1;
        } else break;
      }
      out.push({ kind: "bullets", items });
      continue;
    }
    const num = l.match(/^\d+[.)]\s+(.*)$/);
    if (num) {
      flushPara();
      const items = [num[1].trim()];
      while (i + 1 < lines.length) {
        const nx = lines[i + 1];
        const nn = nx.trim().match(/^\d+[.)]\s+(.*)$/);
        if (nn) {
          items.push(nn[1].trim());
          i += 1;
        } else if (/^\s{2,}\S/.test(nx) && !/^\s*[-*•]\s/.test(nx)) {
          items[items.length - 1] += ` ${nx.trim()}`;
          i += 1;
        } else break;
      }
      out.push({ kind: "numbered", items });
      continue;
    }
    // A question for the admin ("Q: ...") stands on its own line even without a blank line before it.
    if (/^\**Q:/i.test(l)) flushPara();
    para.push(l);
    if (/^\**Q:/i.test(l)) flushPara();
  }
  flushPara();
  return out;
}

/** A line split into plain and **bold** runs (unmatched markers are kept as text). */
export function inlineSpans(text: string): Span[] {
  const spans: Span[] = [];
  const re = /\*\*([^*]+)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) spans.push({ text: text.slice(last, m.index), bold: false });
    spans.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) spans.push({ text: text.slice(last), bold: false });
  return spans.map((s) => ({ ...s, text: s.text.replace(/`([^`]*)`/g, "$1").replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1$2") }));
}

/** The text with every marker removed (for the PDF and for plain-text uses). */
export function plainText(text: string): string {
  return inlineSpans(text)
    .map((s) => s.text)
    .join("");
}
