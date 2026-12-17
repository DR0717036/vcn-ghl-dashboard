// Runs before every request (Next.js 16 "proxy", formerly middleware). No
// session: API calls get 401 JSON, pages go to /login. Only the login page,
// the Auth.js endpoints, Next's own assets, and the logo / rep photos are
// open. Admins may open everything. A signed-in rep may open the pages
// config/pages.json grants their role or address (src/lib/pages.ts: their
// own dashboard at /me, Training, Invoices while the switch is on, and
// anything the owner adds) plus the routes under /api/me; every other page
// answers 404 for them (the page does not exist as far as they can see)
// and every other API route 403. The admin scorecard at / sends a rep to
// /me, their own dashboard. Pages and routes check again themselves
// (src/lib/guard.ts).

import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { mayOpenPage, pageForPath } from "@/lib/pages";
import { roleFor } from "@/lib/users";

const OPEN_PAGES = new Set(["/login"]);

/** A route that answers 404 with the not-found page (src/app/denied/page.tsx); the production server cannot rewrite to an address no route answers. */
const NOT_FOUND_PATH = "/denied";

export default auth((req) => {
  const { pathname } = req.nextUrl;
  if (OPEN_PAGES.has(pathname) || pathname.startsWith("/api/auth/")) return NextResponse.next();
  const email = req.auth?.user?.email;
  const role = roleFor(email);
  if (email && role === "admin") return NextResponse.next();
  if (email && role === "rep") {
    if (pathname.startsWith("/api/me/")) return NextResponse.next();
    // The CMO routes belong to the Ask AI page, which does not exist for a rep: 404, like the page (docs/DECISIONS.md #109).
    if (pathname.startsWith("/api/admin/cmo/")) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
    if (pathname.startsWith("/api/")) return NextResponse.json({ ok: false, error: "This route is for admins only." }, { status: 403 });
    if (pathname === "/") return NextResponse.redirect(new URL("/me", req.nextUrl.origin));
    const page = pageForPath(pathname);
    if (page && mayOpenPage(page, { role, email })) return NextResponse.next();
    return NextResponse.rewrite(new URL(NOT_FOUND_PATH, req.nextUrl.origin));
  }
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });
  }
  const login = new URL("/login", req.nextUrl.origin);
  login.searchParams.set("callbackUrl", pathname + req.nextUrl.search);
  return NextResponse.redirect(login);
});

export const config = {
  // Everything except Next internals, the favicon, the logo, and rep photos.
  matcher: ["/((?!_next/|favicon\.ico|vcn-logo\.png|reps/).*)"],
};
