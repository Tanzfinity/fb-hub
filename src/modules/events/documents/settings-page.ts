import "server-only";
import { departmentCover } from "@/core/department-kind";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { eventsWorkspace } from "../access";

/** Who may set up selling at the property that is open: the start of both settings pages. */
export async function salesSettings(orgSlug: string) {
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  requirePermission(ws, "events.manage");
  const [{ current }, cover] = await Promise.all([getCurrentProperty(ws), departmentCover(ws)]);
  return {
    ws,
    current,
    back: `/app/${ws.organisation.slug}/events/settings`,
    limited: eventsWorkspace(ws, cover, current?.id ?? null).limited,
    failed: cover.failed,
  };
}
