// config/cmo-context.md: the business background the CMO reads on every
// request and the Business Q&A the admin saves (docs/DECISIONS.md #109).
// Reading is plain; the one write the dashboard ever makes to this file is
// an APPEND of a saved answer (fs.appendFileSync), so nothing the owner
// wrote by hand is ever rewritten. Server-only.

import fs from "node:fs";
import path from "node:path";
import { qaAppendText } from "./context";

export const CMO_CONTEXT_FILE = path.join(process.cwd(), "config", "cmo-context.md");
export const BUSINESS_FILE = path.join(process.cwd(), "config", "marketing-business.json");

/** The whole file; empty when it does not exist yet. */
export function readCmoContext(file: string = CMO_CONTEXT_FILE): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** config/marketing-business.json as text, for the prompt (it holds no secrets by rule). */
export function readBusinessJson(file: string = BUSINESS_FILE): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "{}";
  }
}

export const QA_MAX_QUESTION = 500;
export const QA_MAX_ANSWER = 4000;

/** Append one saved answer; returns the text appended. Never rewrites the file. */
export function appendQa(question: string, answer: string, when: string = new Date().toISOString().slice(0, 10), file: string = CMO_CONTEXT_FILE): string {
  const q = question.trim().slice(0, QA_MAX_QUESTION);
  const a = answer.trim().slice(0, QA_MAX_ANSWER);
  if (!q || !a) throw new Error("A saved answer needs both the question and the answer.");
  const existing = readCmoContext(file);
  const text = qaAppendText(existing, q, a, when);
  fs.appendFileSync(file, text, "utf8");
  return text;
}

/** The saved Q&A entries (for the page), newest last. */
export function savedQa(file: string = CMO_CONTEXT_FILE): { question: string; answer: string; when: string }[] {
  const text = readCmoContext(file);
  const idx = text.indexOf("## Business Q&A");
  if (idx < 0) return [];
  const out: { question: string; answer: string; when: string }[] = [];
  const re = /^- \*\*Q \(([^)]*)\):\*\* (.*)\n  \*\*A:\*\* ([\s\S]*?)(?=\n- \*\*Q \(|\n*$)/gm;
  let m: RegExpExecArray | null;
  const section = text.slice(idx);
  while ((m = re.exec(section))) out.push({ when: m[1], question: m[2].trim(), answer: m[3].replace(/\n {2}/g, "\n").trim() });
  return out;
}
