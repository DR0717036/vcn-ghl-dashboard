// Pure rules for the saved CMO chats (owner request 2026-12-17;
// docs/DECISIONS.md #114): the title a chat takes from its first question,
// the Today / This week / Older grouping of the Chats list (New York days,
// weeks Monday to Sunday like the rest of the dashboard) and how many chats
// a user keeps. Import-free so tests/cmo.test.mjs loads it directly.

export const CHATS_KEPT_PER_USER = 200;
export const CHAT_TITLE_MAX = 60;
export type ChatGroup = "Today" | "This week" | "Older";
export const CHAT_GROUPS: readonly ChatGroup[] = ["Today", "This week", "Older"];

/** The first line of the first question, whitespace collapsed, cut to CHAT_TITLE_MAX characters with an ellipsis; "New chat" when empty. */
export function chatTitle(firstQuestion: string, max: number = CHAT_TITLE_MAX): string {
  const line = firstQuestion.replace(/\s+/g, " ").trim();
  if (!line) return "New chat";
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).trimEnd()}…`;
}

const nyParts = (d: Date): { key: string; weekday: number } => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { key: `${get("year")}-${get("month")}-${get("day")}`, weekday: wd < 0 ? 0 : wd };
};

/** The New York day key (YYYY-MM-DD) of the Monday that starts the week holding `d`. */
export function weekMondayKey(d: Date): string {
  const { weekday } = nyParts(d);
  const back = (weekday + 6) % 7; // Monday = 0 days back, Sunday = 6
  return nyParts(new Date(d.getTime() - back * 86_400_000)).key;
}

/** Which list group a chat last touched at `updatedAt` belongs to, as of `now`: the same New York day → Today; this Monday-to-Sunday week → This week; else Older. */
export function chatGroup(updatedAt: string | Date, now: Date = new Date()): ChatGroup {
  const u = typeof updatedAt === "string" ? new Date(updatedAt) : updatedAt;
  if (Number.isNaN(u.getTime())) return "Older";
  const uKey = nyParts(u).key;
  if (uKey === nyParts(now).key) return "Today";
  if (uKey >= weekMondayKey(now) && u.getTime() <= now.getTime() + 60_000) return "This week";
  return "Older";
}
