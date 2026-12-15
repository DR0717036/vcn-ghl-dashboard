// Server-only access to the Meta (Facebook) ads secrets. Never import this
// from a client component. Never log, return, or display the token or the
// ad account ids: report the token's length and the number of accounts only.

export interface MetaEnv {
  token: string;
  /** Ad account ids in the form act_<number>. */
  accountIds: string[];
}

function parseAccounts(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (s.startsWith("act_") ? s : `act_${s}`));
}

/** True when both META_ACCESS_TOKEN and at least one ad account id are set. */
export function metaConfigured(): boolean {
  return Boolean(process.env.META_ACCESS_TOKEN?.trim()) && parseAccounts(process.env.META_AD_ACCOUNT_IDS).length > 0;
}

export function getMetaEnv(): MetaEnv {
  const token = process.env.META_ACCESS_TOKEN?.trim();
  const accountIds = parseAccounts(process.env.META_AD_ACCOUNT_IDS);
  if (!token) throw new Error("META_ACCESS_TOKEN is not set in .env");
  if (accountIds.length === 0) throw new Error("META_AD_ACCOUNT_IDS is not set in .env");
  return { token, accountIds };
}

/** Safe to display: confirms the secrets exist without revealing them. */
export function describeMetaEnv(): { configured: boolean; tokenLength: number; accounts: number } {
  const token = process.env.META_ACCESS_TOKEN?.trim() ?? "";
  return { configured: metaConfigured(), tokenLength: token.length, accounts: parseAccounts(process.env.META_AD_ACCOUNT_IDS).length };
}

/** An ad account id with its digits masked for display ("act_…4321"). */
export function maskAccountId(id: string): string {
  const digits = id.replace(/^act_/, "");
  return `act_…${digits.slice(-4)}`;
}

/** A display name for an ad account: its Meta name, unless Meta gave none or only the numeric id, then the masked id. Account ids are never shown in full. */
export function accountLabel(name: string | null | undefined, id: string): string {
  const t = (name ?? "").trim();
  if (!t || /^\d+$/.test(t) || t === id || t === id.replace(/^act_/, "")) return maskAccountId(id);
  return t;
}
