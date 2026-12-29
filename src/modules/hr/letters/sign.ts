import type { ActionResult } from "@/core/action-result";
import { withFreshSignIn } from "@/lib/supabase/fresh-sign-in";

type Words = {
  incomplete: string;
  password: string;
  wrongPassword: string;
  failed: string;
  done: string;
};

/**
 * Signs with the password typed just now (a phone that wasn't signed in during the last 10
 * minutes). The database checks everything again: whose letter it is, that these are the words that
 * were sent, and when this session signed in.
 */
export async function signWithPassword(
  fd: FormData,
  email: string,
  w: Words,
): Promise<ActionResult> {
  const text = (k: string) => String(fd.get(k) ?? "");
  const fail = (message: string): ActionResult => ({ status: "error", message, at: Date.now() });
  if (text("name").trim().length < 2 || fd.get("agree") !== "on") return fail(w.incomplete);
  if (!text("password")) return fail(w.password);
  try {
    const out = await withFreshSignIn(email, text("password"), (db) =>
      db.rpc("hr_sign_letter", {
        p_id: text("letterId"),
        p_seen_fingerprint: text("fingerprint"),
        p_name: text("name"),
      }),
    );
    if ("problem" in out)
      return fail(out.problem.code === "invalid_credentials" ? w.wrongPassword : w.failed);
    // P0001: words our own functions wrote for people to read.
    if (out.done.error)
      return fail(out.done.error.code === "P0001" ? out.done.error.message : w.failed);
    return { status: "success", message: w.done, at: Date.now() };
  } catch {
    return fail(w.failed);
  }
}
