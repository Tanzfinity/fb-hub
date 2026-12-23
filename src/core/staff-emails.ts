import "server-only";
import { createClient } from "@/lib/supabase/server";
import { fetchInChunks } from "@/lib/supabase/fetch-all";
import { can, type Workspace } from "./tenancy";
import {
  WORKSPACE_MANAGEMENT_PERMISSIONS,
  WORKSPACE_SUPERVISOR_PERMISSIONS,
} from "./workspace-level";

const ABOVE_STAFF = [...WORKSPACE_MANAGEMENT_PERMISSIONS, ...WORKSPACE_SUPERVISOR_PERMISSIONS];

/**
 * Email addresses by membership id: the signed-in person's own, and every colleague's for someone
 * with more access than ordinary staff (owner, 23/12/2026). Anyone else asked for is simply missing.
 * The rule lives in `staff_emails()`; the check here only saves a call that could return nothing.
 * Never use an address as a name.
 */
export async function staffEmails(
  ws: Workspace,
  membershipIds: string[],
): Promise<Map<string, string>> {
  const emails = new Map<string, string>();
  if (ws.user.email && membershipIds.includes(ws.membershipId))
    emails.set(ws.membershipId, ws.user.email);
  const others = membershipIds.filter((id) => id !== ws.membershipId);
  if (others.length === 0 || !ABOVE_STAFF.some((p) => can(ws, p))) return emails;
  const supabase = await createClient();
  const { data, error } = await fetchInChunks(others, 200, (chunk) =>
    supabase.rpc("staff_emails", { p_org: ws.organisation.id, p_memberships: chunk }),
  );
  if (error) console.error("staff emails failed", error.code ?? "");
  for (const r of data ?? []) emails.set(r.membership_id, r.email);
  return emails;
}
