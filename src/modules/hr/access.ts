import "server-only";
import { notFound } from "next/navigation";
import { can, getWorkspace, requireModule } from "@/core/tenancy";

/** The way into every HR management page: Staff and HR & Pay on, and hr.view. The page then asks for two-step sign-in. */
export async function getHrWorkspace(orgSlug: string) {
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "hr.view")) notFound();
  return ws;
}
