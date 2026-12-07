"use client";

// The menu button in the top bar, shown on phones only (CSS), that opens
// the sidebar as a slide-over. It only sends an event; Sidebar.tsx listens.

import { SIDEBAR_EVENT } from "./Sidebar";

export default function SidebarToggle() {
  return (
    <button type="button" className="sb-burger" aria-label="Open the menu" aria-controls="sidebar" onClick={() => window.dispatchEvent(new Event(SIDEBAR_EVENT))}>
      <svg viewBox="0 0 20 20" width="22" height="22" aria-hidden="true">
        <path d="M3 5h14M3 10h14M3 15h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </button>
  );
}
