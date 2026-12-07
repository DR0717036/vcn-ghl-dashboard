// Ask AI (owner request 2026-12-07): a placeholder until the page is built.
// Admins only by default; a rep can be granted it in config/pages.json
// (askAi.emails) without a code change. Anyone else gets 404.

import { requirePage } from "@/lib/guard";
import PagePlaceholder from "../PagePlaceholder";

export const dynamic = "force-dynamic";

export default async function AskAiPage() {
  await requirePage("askAi", "/ask-ai");
  return (
    <PagePlaceholder icon="askai" title="Ask AI" pill="Placeholder">
      Ask questions about the dashboard&rsquo;s numbers in plain language. Not connected yet; nothing is sent anywhere from this page.
    </PagePlaceholder>
  );
}
