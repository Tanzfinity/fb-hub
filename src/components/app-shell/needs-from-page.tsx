import type { Workspace } from "@/core/tenancy";
import { needsOfPage } from "./needs-server";
import { NeedsGiven } from "./needs-given";

/**
 * For pages that read the Action Centre themselves (`pageReadsActionCentre`): hands the same list
 * to the red number and the staff tabs, so a page view never reads it twice. A failure is handed
 * over as one: no number, never a wrong 0. Put it inside its own Suspense.
 */
export async function NeedsFromPage({ ws }: { ws: Workspace }) {
  return <NeedsGiven result={await needsOfPage(ws)} />;
}
