"use client";

// Semester control for the Submissions section (owner request 2026-10-20;
// compact form 2026-12-17, decision #118). Sits in the title row of the first
// Veteran card and switches the Veteran cards and the IAU part of Program
// Submissions between the configured semesters (config/ghl-mapping.json
// semesters.list). The control itself shows only a short label at a fixed
// width ("Current", "SS2 '27", "FS2 '26"); the full explanation is the tooltip
// and each option's description line in the menu, never inline, so the card
// layout never stretches. The choice lives in the URL (?semester=KEY) so the
// page, its drilldowns and CSV exports agree; the default keeps the URL clean.
// The card it sits in opens a drilldown on click, so the control stops its own
// clicks from bubbling up to the card.

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { SemesterOption } from "@/lib/mapping-config";

export type { SemesterOption };

export default function SemesterPicker({ options, active, hint, basePath = "/", anchor = "sec-submissions" }: { options: SemesterOption[]; active: string; hint: string; basePath?: string; anchor?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const choose = (key: string) => {
    const next = new URLSearchParams(params.toString());
    const opt = options.find((o) => o.key === key);
    if (!opt || opt.isDefault) next.delete("semester");
    else next.set("semester", key);
    const qs = next.toString();
    setOpen(false);
    router.push(qs ? `${basePath}?${qs}#${anchor}` : `${basePath}#${anchor}`);
  };
  const current = options.find((o) => o.key === active) ?? options.find((o) => o.isDefault) ?? options[0];
  const currentText = current ? (current.key === "" ? `Current: ${current.description}` : `${current.label} · ${current.description}`) : "";
  const title = `${currentText}${currentText ? "\n\n" : ""}${hint}`;
  return (
    <div className="sem-pick" ref={ref} data-semester-active={active} onClick={(e) => e.stopPropagation()}>
      <button type="button" className="sem-pick-btn" title={title} aria-haspopup="listbox" aria-expanded={open} aria-label={`Semester: ${current?.short ?? ""}. ${currentText}`} onClick={() => setOpen((v) => !v)}>
        <span className="sem-pick-short">{current?.short ?? "—"}</span>
        <span className="sem-pick-chev" aria-hidden="true">
          ▾
        </span>
      </button>
      {open ? (
        <ul className="sem-pick-menu" role="listbox" aria-label="Semester shown on the Veteran cards">
          {options.map((o) => (
            <li key={o.key || "current"} role="option" aria-selected={o.key === active}>
              <button type="button" className={`sem-pick-item${o.key === active ? " is-active" : ""}`} title={`${o.label} · ${o.description}`} onClick={() => choose(o.key)}>
                <span className="sem-pick-item-short">{o.short}</span>
                <span className="sem-pick-item-name">{o.label}</span>
                <span className="sem-pick-item-desc">{o.description}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
