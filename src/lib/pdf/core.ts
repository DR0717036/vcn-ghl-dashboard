// A small PDF writer with no dependency: Letter-sized pages (portrait or
// landscape), the built-in Helvetica fonts (WinAnsi text; other characters
// become "?"), filled rectangles in gray or RGB, rules and text. Shared by
// the payroll invoice (src/lib/payroll/pdf.ts) and the Marketing exports
// (src/lib/marketing/pdf.ts). Nothing here touches GHL or Meta.

export interface PageSize {
  w: number;
  h: number;
}
export const LETTER_PORTRAIT: PageSize = { w: 612, h: 792 };
export const LETTER_LANDSCAPE: PageSize = { w: 792, h: 612 };

/** RGB, each 0..1. */
export type RGB = [number, number, number];

/** "#1677ff" → RGB. */
export function rgb(hex: string): RGB {
  const h = hex.replace("#", "");
  const v = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return [parseInt(v.slice(0, 2), 16) / 255, parseInt(v.slice(2, 4), 16) / 255, parseInt(v.slice(4, 6), 16) / 255];
}
const rgbOp = (c: RGB) => `${c[0].toFixed(3)} ${c[1].toFixed(3)} ${c[2].toFixed(3)}`;

const WINANSI: Record<string, number> = { "–": 0x96, "—": 0x97, "•": 0x95, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "€": 0x80, "™": 0x99, "½": 0xbd, "×": 0xd7, "÷": 0xf7, "·": 0xb7 };

/** Escape a string for a PDF literal, mapping the few typographic characters WinAnsi has. */
export function pdfText(s: string): string {
  let out = "";
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 63;
    const mapped = WINANSI[ch];
    const c = mapped !== undefined ? String.fromCharCode(mapped) : code < 32 || code > 255 ? "?" : ch;
    out += c === "\\" ? "\\\\" : c === "(" ? "\\(" : c === ")" ? "\\)" : c;
  }
  return out;
}

/** Approximate Helvetica width of a string at a size (good enough for alignment and clipping). */
export function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += /[0-9]/.test(ch) ? 0.556 : /[A-Z]/.test(ch) ? 0.69 : /[ .,:;'|il!tfrjI]/.test(ch) ? 0.3 : /[mwMW]/.test(ch) ? 0.85 : 0.56;
  return w * size;
}

/** Clip a string to a width with an ellipsis. */
export function clip(s: string, size: number, maxWidth: number): string {
  if (textWidth(s, size) <= maxWidth) return s;
  let t = s;
  while (t.length > 1 && textWidth(t + "...", size) > maxWidth) t = t.slice(0, -1);
  return t + "...";
}

export type Align = "left" | "right" | "center";

/** One page's drawing operations, in RGB. */
export class PdfPage {
  ops: string[] = [];
  constructor(public readonly size: PageSize) {}
  /** A filled rectangle (x, y = bottom-left in PDF points). */
  fill(x: number, y: number, w: number, h: number, color: RGB): void {
    this.ops.push(`${rgbOp(color)} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }
  /** A rectangle outline. */
  stroke(x: number, y: number, w: number, h: number, color: RGB, width = 0.6): void {
    this.ops.push(`${rgbOp(color)} RG ${width} w ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
  }
  line(x1: number, y1: number, x2: number, y2: number, color: RGB, width = 0.6): void {
    this.ops.push(`${rgbOp(color)} RG ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  }
  /** Text at a baseline; `x` is the left edge, right edge or centre per `align`. */
  text(x: number, y: number, s: string, size: number, color: RGB, opts: { bold?: boolean; align?: Align; maxWidth?: number } = {}): void {
    const str = opts.maxWidth ? clip(s, size, opts.maxWidth) : s;
    const w = textWidth(str, size);
    const xx = opts.align === "right" ? x - w : opts.align === "center" ? x - w / 2 : x;
    this.ops.push(`${rgbOp(color)} rg BT /${opts.bold ? "F2" : "F1"} ${size} Tf ${xx.toFixed(2)} ${y.toFixed(2)} Td (${pdfText(str)}) Tj ET`);
  }
}

/** Build the PDF file from pages (any object with `ops`; `size` per page, else `defaultSize`). */
export function assemblePdf(pages: { ops: string[]; size?: PageSize }[], defaultSize: PageSize = LETTER_PORTRAIT): Buffer {
  const objects: string[] = [];
  const add = (body: string) => {
    objects.push(body);
    return objects.length;
  };
  const catalog = add("");
  const pagesObj = add("");
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const pageIds: number[] = [];
  for (const p of pages) {
    const size = p.size ?? defaultSize;
    const content = p.ops.join("\n");
    const stream = add(`<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`);
    pageIds.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${size.w} ${size.h}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${stream} 0 R >>`));
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  let out = "%PDF-1.4\n%âãÏÓ\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
