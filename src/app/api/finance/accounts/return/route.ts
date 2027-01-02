import { createClient } from "@/lib/supabase/server";
import { callAccounts } from "@/modules/finance/link-call";
import { afterSignIn, isState, UNKNOWN_SIGN_IN } from "@/modules/finance/links";

/** Only ever to a page of this app: the address is a path that afterSignIn() builds, never one from the request. */
const go = (path: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: path, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });

/**
 * The one address that the sign-in page of the accounting software sends people back to. It checks nothing itself: the
 * Edge Function asks the database whether this state was begun by the person who is signed in here, once, within 10
 * minutes. The code is passed on and is never kept, logged or put into another address.
 */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const state = q.get("state");
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) return go("/sign-in?notice=accounts_session");
  if (!isState(state)) return go(UNKNOWN_SIGN_IN);
  const code = q.get("code");
  const answer = await callAccounts(
    supabase,
    code && !q.has("error")
      ? { action: "return", state, code }
      : { action: "return", state, cancelled: true },
  );
  return go(afterSignIn(answer));
}
