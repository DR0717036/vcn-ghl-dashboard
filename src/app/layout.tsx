import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import type { ReactNode } from "react";
import "@/styles/tokens.css";
import "@/styles/base.css";
import { currentUser } from "@/auth";
import { invoicesEnabled } from "@/lib/features";
import { navPagesFor, sidebarStorageKey } from "@/lib/pages";
import { ME_SECTIONS } from "./me/sections";
import { SECTIONS } from "./sections";
import Sidebar from "./Sidebar";
import SidebarToggle from "./SidebarToggle";
import UserMenu from "./UserMenu";

// Self-hosted by Next.js at build time: no request to Google Fonts at runtime.
const manrope = Manrope({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-manrope",
  display: "swap",
});

export const metadata: Metadata = {
  title: "VCN Sales Dashboard",
  description: "Veteran Careers Network sales dashboard on Go High Level data (read-only)",
  icons: { icon: "/vcn-logo.png" },
};

/** Applies the remembered "collapsed" choice before the first paint, so the sidebar never flashes open (Sidebar.tsx). */
function bootScript(storageKey: string): string {
  return `try{if(localStorage.getItem(${JSON.stringify(storageKey)})==="1")document.documentElement.setAttribute("data-sidebar","collapsed")}catch(e){}`;
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Signed-out visitors only ever see the login page, so the sidebar and the
  // user block are omitted until there is a session. The top bar keeps the
  // brand, the name and Sign out; every page link lives in the sidebar
  // (owner request 2026-12-07).
  const user = await currentUser();
  const showInvoices = invoicesEnabled();
  const repSections = showInvoices ? ME_SECTIONS : ME_SECTIONS.filter((s) => s.id !== "me-invoices");
  return (
    <html lang="en" className={manrope.variable} suppressHydrationWarning>
      <body>
        {user ? <script dangerouslySetInnerHTML={{ __html: bootScript(sidebarStorageKey(user)) }} /> : null}
        <header className="topbar topbar-sticky">
          <div className="topbar-inner">
            {user ? <SidebarToggle /> : null}
            <a className="brand" href={user?.role === "rep" ? "/me" : "/"}>
              {/* VCN logo (public/vcn-logo.png), left of the title; Intelagent branding everywhere else. */}
              <img className="brand-logo" src="/vcn-logo.png" alt="Veteran Careers Network" width={44} height={44} />
              <span>VCN Sales Dashboard</span>
            </a>
            <span className="brand-sub">by Intelagent Media</span>
            {user ? <UserMenu user={user} /> : null}
          </div>
        </header>
        {user ? (
          <div className="shell">
            <Sidebar pages={navPagesFor(user)} dashboardHref={user.role === "rep" ? "/me" : "/"} dashboardSections={user.role === "rep" ? repSections : SECTIONS} repSections={repSections} storageKey={sidebarStorageKey(user)} />
            <div className="shell-main">
              <main>{children}</main>
              <footer className="foot">Read-only view of Go High Level. This dashboard never changes CRM data.</footer>
            </div>
          </div>
        ) : (
          <>
            <main>{children}</main>
            <footer className="foot">Read-only view of Go High Level. This dashboard never changes CRM data.</footer>
          </>
        )}
      </body>
    </html>
  );
}
