// Where src/proxy.ts sends a signed-in rep who asks for a page they may not
// open (config/pages.json): the request is rewritten here (the address bar
// keeps the page they typed) and this route answers 404 with the not-found
// page, so the page does not exist as far as they can see. A real route is
// used because the production server cannot rewrite to an address no route
// answers (that gave a 500 on the host on 2026-12-07). Opening /denied
// directly answers the same 404.

import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default function DeniedPage() {
  notFound();
}
