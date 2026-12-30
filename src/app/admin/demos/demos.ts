import "server-only";
import { getSessionClaims } from "@/core/auth";
import { loaded } from "@/lib/supabase/loaded";
import { requireAdmin } from "../guard";

export type DemoState =
  "not_opened" | "preparing" | "failed" | "running" | "ended" | "bought" | "deleting";

export type GivenDemo = {
  id: string;
  kind: "own" | "sample";
  state: DemoState;
  business: string;
  contact: string;
  email: string;
  modules: string[];
  ends_at: string;
  created_at: string;
  organisation_id: string | null;
  opened_at: string | null;
  last_opened_at: string | null;
  has_account: boolean;
  bought_at: string | null;
  /** An own workspace that is over: the moment it may be deleted, a midnight. */
  kept_until: string | null;
  delete_warning: boolean;
  delete_failed: boolean;
};

type Demos = { copies: number; copies_max: number; demos: GivenDemo[] };

/** The demos given so far, or null for an administrator who hasn't passed two-step sign-in. The database checks the same. */
export async function givenDemos(path: string): Promise<Demos | null> {
  const supabase = await requireAdmin(path);
  if ((await getSessionClaims())?.aal !== "aal2") return null;
  const { data } = await loaded(supabase.rpc("admin_demos"));
  return data as Demos;
}
