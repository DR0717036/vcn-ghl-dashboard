"use client";

// Persistent left sidebar (owner request 2026-12-07; replaces the dock).
// GHL-style nav: dark navy, Manrope, monochrome line icons (NavIcon.tsx,
// light gray, white on the active row), the active row on a lighter navy
// pill with a thin yellow marker at the left edge, a divider between
// Dashboard and the other pages. The entries come from the server (src/lib/pages.ts:
// only the pages this person may open). The Dashboard entry expands to the
// sections of the page being looked at: on the dashboard itself a click
// scrolls to the band and the band in view is highlighted as the page
// scrolls (IntersectionObserver, largest visible share wins); anywhere else
// the sections link back to the dashboard's anchors. Collapse to an icon
// rail with the button at the bottom; the choice is kept in localStorage
// under a key per account, and an inline script in the layout applies it
// before the first paint so the rail never flashes open (the CSS keys off
// html[data-sidebar="collapsed"]; this component only mirrors it in state
// for labels and aria). On phones (max-width 900px) the sidebar is a
// slide-over opened from the top bar's menu button (SidebarToggle.tsx sends
// a "vcn:sidebar" event); Escape, the backdrop or navigating closes it.
// Nothing here reads or writes any data.

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { NavPage } from "@/lib/pages";
import NavIcon from "./NavIcon";
import type { Section } from "./sections";

export const SIDEBAR_EVENT = "vcn:sidebar";
const PHONE = "(max-width: 900px)";

export interface SidebarProps {
  pages: NavPage[];
  /** "/" for admins, "/me" for reps. */
  dashboardHref: string;
  /** The admin scorecard's sections (shown under Dashboard on / and from other pages for admins). */
  dashboardSections: Section[];
  /** The rep page's sections (shown under Dashboard on /me, also when an admin is viewing as a rep). */
  repSections: Section[];
  storageKey: string;
}

function isActivePage(pathname: string, p: NavPage): boolean {
  if (p.key === "dashboard") return pathname === "/" || pathname === "/me" || pathname.startsWith("/me/");
  if (p.key === "settings") return pathname.startsWith("/settings") || pathname.startsWith("/mapping");
  return pathname === p.href || pathname.startsWith(p.href + "/");
}

export default function Sidebar({ pages, dashboardHref, dashboardSections, repSections, storageKey }: SidebarProps) {
  const pathname = usePathname() ?? "/";
  const onDashboard = pathname === "/" || pathname === "/me" || pathname.startsWith("/me/");
  const sections = pathname === "/me" || pathname.startsWith("/me/") ? repSections : dashboardSections;
  const sectionBase = onDashboard ? "" : dashboardHref;

  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false); // phone slide-over
  const [expanded, setExpanded] = useState(true); // Dashboard sections shown
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const reduced = useRef(false);
  const asideRef = useRef<HTMLElement | null>(null);

  // mirror the attribute the layout's boot script set before paint
  useEffect(() => {
    setCollapsed(document.documentElement.getAttribute("data-sidebar") === "collapsed");
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    const root = document.documentElement;
    if (next) root.setAttribute("data-sidebar", "collapsed");
    else root.removeAttribute("data-sidebar");
    try {
      if (next) localStorage.setItem(storageKey, "1");
      else localStorage.removeItem(storageKey);
    } catch {
      /* private mode or storage off: the choice lasts for this page only */
    }
  };

  // phone slide-over: opened by the top bar button, closed by Escape, the backdrop or navigating
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    const onToggle = () => setOpen((v) => !v);
    window.addEventListener(SIDEBAR_EVENT, onToggle);
    return () => window.removeEventListener(SIDEBAR_EVENT, onToggle);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    asideRef.current?.querySelector<HTMLElement>("a, button")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);
  useEffect(() => {
    close();
  }, [pathname, close]);
  useEffect(() => {
    document.documentElement.classList.toggle("sb-phone-open", open);
    return () => document.documentElement.classList.remove("sb-phone-open");
  }, [open]);

  // the band in view, while on the dashboard
  useEffect(() => {
    if (!onDashboard) {
      setActiveSection(null);
      return;
    }
    const ratios = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) ratios.set((e.target as HTMLElement).id, e.isIntersecting ? e.intersectionRatio : 0);
        let best: string | null = null;
        let bestRatio = 0;
        for (const [id, r] of ratios) if (r > bestRatio) [best, bestRatio] = [id, r];
        if (best) setActiveSection(best);
      },
      { threshold: [0, 0.1, 0.25, 0.5, 0.75, 1], rootMargin: "-120px 0px -30% 0px" },
    );
    for (const s of sections) {
      const el = document.getElementById(s.id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [onDashboard, sections]);

  const goTo = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    if (!onDashboard) return; // a plain link back to the dashboard's anchor
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ behavior: reduced.current ? "auto" : "smooth", block: "start" });
    history.replaceState(null, "", `#${id}`);
    setActiveSection(id);
    if (window.matchMedia(PHONE).matches) close();
  };

  const dashboardClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!onDashboard) return;
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: reduced.current ? "auto" : "smooth" });
    history.replaceState(null, "", pathname);
    setActiveSection(null);
    if (window.matchMedia(PHONE).matches) close();
  };

  const icon = (name: Section["icon"], small = false) => (
    <span className={`sb-ico${small ? " sb-ico-sm" : ""}`} aria-hidden="true">
      <NavIcon name={name} size={small ? 16 : 20} />
    </span>
  );

  return (
    <>
      <aside id="sidebar" ref={asideRef} className={`sidebar${open ? " is-open" : ""}`} aria-label="Main navigation">
        <nav className="sb-nav">
          <ul className="sb-list">
            {pages.map((p, i) => {
              const active = isActivePage(pathname, p);
              const divider = i === 1 && pages[0].key === "dashboard" ? <li key="divider" className="sb-divider" role="separator" /> : null;
              if (p.key === "dashboard") {
                return (
                  <li key={p.key} className={`sb-li sb-group${expanded ? " is-expanded" : ""}`} data-tip={p.label}>
                    <div className="sb-row">
                      <a className={`sb-item${active ? " is-active" : ""}`} href={p.href} aria-current={active ? "page" : undefined} title={collapsed ? p.label : undefined} onClick={dashboardClick}>
                        {icon(p.icon)}
                        <span className="sb-label">{p.label}</span>
                      </a>
                      <button type="button" className="sb-chevron" aria-expanded={expanded} aria-controls="sb-sections" aria-label={expanded ? "Hide the dashboard sections" : "Show the dashboard sections"} onClick={() => setExpanded((v) => !v)}>
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </button>
                    </div>
                    <ul className="sb-sub" id="sb-sections" aria-label="Dashboard sections">
                      <li className="sb-sub-title" aria-hidden="true">
                        {p.label}
                      </li>
                      {sections.map((s) => {
                        const cur = onDashboard && activeSection === s.id;
                        return (
                          <li key={s.id}>
                            <a className={`sb-sub-item${cur ? " is-active" : ""}`} href={`${sectionBase}#${s.id}`} aria-current={cur ? "location" : undefined} title={s.desc} onClick={(e) => goTo(e, s.id)}>
                              {icon(s.icon, true)}
                              <span className="sb-label">{s.name}</span>
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                );
              }
              return (
                <Fragment key={p.key}>
                  {divider}
                <li className="sb-li" data-tip={p.label}>
                  <a className={`sb-item${active ? " is-active" : ""}`} href={p.href} aria-current={active ? "page" : undefined} title={collapsed ? p.label : p.desc}>
                    {icon(p.icon)}
                    <span className="sb-label">{p.label}</span>
                  </a>
                </li>
                </Fragment>
              );
            })}
          </ul>
        </nav>
        <div className="sb-foot">
          <button type="button" className="sb-collapse" onClick={toggleCollapsed} aria-pressed={collapsed} aria-label={collapsed ? "Expand the sidebar" : "Collapse the sidebar to icons"} title={collapsed ? "Expand" : "Collapse"}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className="sb-collapse-icon">
              <path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="sb-label">{collapsed ? "Expand" : "Collapse"}</span>
          </button>
        </div>
      </aside>
      <div className="sb-backdrop" hidden={!open} onClick={close} aria-hidden="true" />
    </>
  );
}
