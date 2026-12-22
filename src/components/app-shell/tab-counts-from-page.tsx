import { loadMenuScope } from "@/core/home";
import type { Workspace } from "@/core/tenancy";
import { loadTabSource } from "./tab-counts-server";
import { TabCountsGiven } from "./tab-counts-given";

/**
 * For pages that already read the Action Centre (`pageReadsActionCentre`): gives the same list
 * (request-cached, so no second read of it) to the area tabs, instead of the browser asking for
 * it again. Nothing when it could not be read: the tabs then show no count, never a wrong 0.
 */
export async function TabCountsFromPage({ ws }: { ws: Workspace }) {
  // People whose home is their department: their tabs use the shared read (needs-provider.tsx).
  if (await loadMenuScope(ws)) return null;
  const source = await loadTabSource(ws);
  if (!source) return null;
  return <TabCountsGiven countsUrl={`/app/${ws.organisation.slug}/tab-counts`} source={source} />;
}
