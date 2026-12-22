import type { ReactNode } from "react";
import { getCurrentProperty } from "@/core/properties";
import type { Workspace } from "@/core/tenancy";
import { PropertyLinks } from "./property-links";

/**
 * Makes the links inside open the department's own property when another one is chosen in the
 * header. With one property, or the same one chosen, it adds nothing at all; finding out costs
 * no database call (the properties come with the workspace, the choice is a cookie).
 */
export async function AtProperty({
  ws,
  deptId,
  locationId,
  children,
}: {
  ws: Workspace;
  deptId: string;
  /** Null for a department of the whole business: its links keep the chosen property. */
  locationId: string | null;
  children: ReactNode;
}) {
  if (!locationId || (await isCurrent(ws, locationId))) return children;
  return (
    <PropertyLinks base={`/app/${ws.organisation.slug}`} deptId={deptId} locationId={locationId}>
      {children}
    </PropertyLinks>
  );
}

async function isCurrent(ws: Workspace, locationId: string) {
  try {
    const { current, properties } = await getCurrentProperty(ws);
    // One they may not choose could not be switched to anyway.
    return current?.id === locationId || !properties.some((p) => p.id === locationId);
  } catch {
    return true;
  }
}
