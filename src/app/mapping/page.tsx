// The Mapping page moved to Settings (first tab) on 2026-12-07. Old links
// (emails, bookmarks) land here and go on to /settings; a #tracker anchor
// survives the redirect in every browser.

import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function MappingRedirect() {
  redirect("/settings");
}
