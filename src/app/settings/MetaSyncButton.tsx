"use client";

// Settings › Mapping: run the Meta ads sync now. Posts to this dashboard's
// own /api/admin/meta-sync; the sync only ever reads from Meta.

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function MetaSyncButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setMessage("Reading from Meta… a run takes one to three minutes.");
    try {
      const res = await fetch("/api/admin/meta-sync", { method: "POST" });
      const body = (await res.json()) as { ok?: boolean; error?: string; skipped?: string; summary?: string };
      if (body.skipped) setMessage(`Not run: ${body.skipped}`);
      else if (!res.ok) setMessage(`Sync failed: ${body.error ?? res.statusText}`);
      else setMessage(body.ok ? `Sync complete. ${body.summary ?? ""}` : `Sync finished with problems. ${body.summary ?? ""}`);
      router.refresh();
    } catch (err) {
      setMessage(`Sync failed: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="refresh">
      <button type="button" onClick={run} disabled={busy} className="btn">
        {busy ? "Syncing…" : "Sync from Meta now"}
      </button>
      {message ? <span className="refresh-msg">{message}</span> : null}
    </div>
  );
}
