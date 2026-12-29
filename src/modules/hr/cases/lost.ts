import { unstable_rethrow } from "next/navigation";
import type { ActionResult } from "@/core/action-result";

/**
 * A lost connection makes a server action throw, and an unhandled throw replaces the page with "Something went
 * wrong": the words typed, and the only way to a report's code, would go with it. This says so in the form instead.
 */
export async function orLost(call: Promise<ActionResult>, lost: string): Promise<ActionResult> {
  try {
    return await call;
  } catch (error) {
    unstable_rethrow(error); // Next's own: a redirect to the sign-in page
    return { status: "error", message: lost };
  }
}
