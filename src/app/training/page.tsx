// Training (owner request 2026-12-07): a placeholder until the page is
// built. Open to admins and reps (config/pages.json).

import { requirePage } from "@/lib/guard";
import PagePlaceholder from "../PagePlaceholder";

export const dynamic = "force-dynamic";

export default async function TrainingPage() {
  await requirePage("training", "/training");
  return (
    <PagePlaceholder icon="training" title="Training" pill="Placeholder">
      Training material for the sales team will live here. There is nothing to show yet.
    </PagePlaceholder>
  );
}
