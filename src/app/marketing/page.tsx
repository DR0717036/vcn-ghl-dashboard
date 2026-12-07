// Marketing (owner request 2026-12-07): a placeholder until the page is
// built. Admins only by default (config/pages.json); anyone else gets 404.

import { requirePage } from "@/lib/guard";
import PagePlaceholder from "../PagePlaceholder";

export const dynamic = "force-dynamic";

export default async function MarketingPage() {
  await requirePage("marketing", "/marketing");
  return (
    <PagePlaceholder icon="marketing" title="Marketing" pill="Coming soon">
      Campaign and lead-source reporting will live here. Until then, the Leads section of the Dashboard has new leads by campaign and source.
    </PagePlaceholder>
  );
}
