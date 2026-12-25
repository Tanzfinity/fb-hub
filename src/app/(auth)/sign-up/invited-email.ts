import "server-only";
import { createClient } from "@/lib/supabase/server";

/**
 * The address an open invitation was sent to, for the sign-up form. Looked up from the invitation
 * in `next`, so the email itself is never in the page's address (and so never in the host's logs
 * or the browser's history).
 */
export async function invitedEmail(next: string): Promise<string> {
  const token = /^\/invite\/([A-Za-z0-9_-]{32,128})$/.exec(next)?.[1];
  if (!token) return "";
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_invitation", { p_token: token });
  const invitation = data?.[0];
  return invitation?.status === "valid" ? invitation.email : "";
}
