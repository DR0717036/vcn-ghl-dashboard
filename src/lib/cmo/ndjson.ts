// Newline-delimited JSON frames for the CMO answer stream (docs/DECISIONS.md
// #115): the route writes one JSON object per line from the first byte on
// (a start frame, a heartbeat every few seconds while the model thinks, the
// text as it arrives, then one done frame), so no proxy between Railway and
// the browser sees an idle connection. Pure and import-free so the browser
// code and tests/cmo.test.mjs share it.

export const HEARTBEAT_MS = 10_000;

export type CmoFrame =
  | { type: "start"; chatId: string | null }
  | { type: "ping"; t: number }
  | { type: "delta"; text: string }
  | ({ type: "done" } & Record<string, unknown>);

export function encodeFrame(frame: CmoFrame | Record<string, unknown>): string {
  return `${JSON.stringify(frame)}\n`;
}

/** Feed chunks as they arrive; complete lines come back as frames, a partial last line waits for the next chunk. Lines that are not JSON are skipped. */
export class NdjsonParser {
  private buf = "";
  feed(chunk: string): CmoFrame[] {
    this.buf += chunk;
    const out: CmoFrame[] = [];
    let idx: number;
    while ((idx = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, idx).trim();
      this.buf = this.buf.slice(idx + 1);
      if (!line) continue;
      try {
        out.push(JSON.parse(line) as CmoFrame);
      } catch {
        /* a torn or foreign line: skip it */
      }
    }
    return out;
  }
  /** The last line when the stream ends without a newline. */
  flush(): CmoFrame[] {
    const line = this.buf.trim();
    this.buf = "";
    if (!line) return [];
    try {
      return [JSON.parse(line) as CmoFrame];
    } catch {
      return [];
    }
  }
}
