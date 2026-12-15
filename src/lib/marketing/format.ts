// Formatting helpers shared by the Marketing page's server and client parts.
// No server-only imports here: client components import from this file so
// the database never lands in a browser bundle.

export const usd = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2 });
export const n = (v: number) => v.toLocaleString("en-US");
