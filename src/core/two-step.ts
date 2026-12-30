import type { Workspace } from "./tenancy";

/**
 * Whether what asks for two-step sign-in is open in this workspace: this session passed the code,
 * or the business is a demo. (In a business's own demo, somebody who added an authenticator app
 * themselves is sent to the code before any page: getWorkspace.) The one rule for pages and actions;
 * the database decides with the same rule (private.two_step_ok). A person's permissions and the
 * business's modules are checked besides. Never use it for the Taventra Console or an account.
 */
export function twoStepOk(ws: {
  user: Pick<Workspace["user"], "aal">;
  organisation: Pick<Workspace["organisation"], "is_demo">;
}): boolean {
  return ws.user.aal === "aal2" || ws.organisation.is_demo;
}
