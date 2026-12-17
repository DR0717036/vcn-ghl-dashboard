"use client";

// Settings › Marketing targets: the admin form (owner request 2026-12-17;
// docs/DECISIONS.md #110). Posts to this dashboard's own
// /api/admin/marketing/targets; nothing here touches GHL or Meta.

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Targets } from "@/lib/marketing/targets";

const asText = (v: number | null) => (v === null ? "" : String(v));

export default function TargetsForm({ initial }: { initial: Targets }) {
  const router = useRouter();
  const [cps, setCps] = useState(asText(initial.cps));
  const [cpwVeteran, setCpwVeteran] = useState(asText(initial.cpwVeteran));
  const [cpwArmy, setCpwArmy] = useState(asText(initial.cpwArmy));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/marketing/targets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cps, cpwVeteran, cpwArmy }) });
      const body = (await res.json()) as { ok?: boolean; error?: string; message?: string };
      setMessage(res.ok && body.ok ? (body.message ?? "Saved.") : `Not saved: ${body.error ?? res.statusText}`);
      if (res.ok) router.refresh();
    } catch (err) {
      setMessage(`Not saved: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="mkt-targets"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      data-targets-form
    >
      <div className="mkt-targets-form">
        <label>
          <span>Target cost per submission ($)</span>
          <input inputMode="decimal" value={cps} onChange={(e) => setCps(e.target.value)} placeholder="blank = provisional" name="cps" />
        </label>
        <label>
          <span>Target cost per won · Veteran ($)</span>
          <input inputMode="decimal" value={cpwVeteran} onChange={(e) => setCpwVeteran(e.target.value)} placeholder="blank = provisional" name="cpwVeteran" />
        </label>
        <label>
          <span>Target cost per won · Army ($)</span>
          <input inputMode="decimal" value={cpwArmy} onChange={(e) => setCpwArmy(e.target.value)} placeholder="blank = provisional" name="cpwArmy" />
        </label>
      </div>
      <div className="mkt-targets-actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Saving…" : "Save targets"}
        </button>
        <span className="note">Leave a field blank to clear that target; the page then uses the provisional threshold for it and says so.</span>
        {message ? <span className="refresh-msg">{message}</span> : null}
      </div>
    </form>
  );
}
