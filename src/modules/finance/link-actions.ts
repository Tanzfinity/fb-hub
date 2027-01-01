"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, runAction, throwDbError, type ActionContext } from "@/core/server-action";
import { twoStepOk } from "@/core/two-step";
import { finance, read, refuse } from "./action-tools";
import { callAccounts, type AccountsAnswer } from "./link-call";
import { isSignInPage, problemIn } from "./links";

const MANAGE = ["finance.manage", "integrations.manage"] as const;

/** The function's refusal in words; the database's own are shown as they are. */
function orSay(answer: AccountsAnswer | null, t: ActionContext["t"]): AccountsAnswer {
  if (!answer) throw new ActionError(t("links.problem.failed"), { retry: true });
  if (answer.error === "refused" && answer.message) throw new ActionError(answer.message);
  return answer;
}

/** Gives the address of the sign-in page; the form then goes there, in the same tab. */
export async function startLink(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(
    fd,
    [...MANAGE],
    async ({ ws, supabase, t }) => {
      const { company } = await read(fd, z.object({ company: z.uuid() }), t);
      const answer = orSay(
        await callAccounts(supabase, {
          action: "start",
          org: ws.organisation.id,
          slug: ws.organisation.slug,
          company,
        }),
        t,
      );
      if (!isSignInPage(answer.url, ws.organisation.slug))
        throw new ActionError(t(`links.problem.${problemIn(answer.error) ?? "failed"}`));
      return { message: undefined, data: { url: answer.url } };
    },
    false,
  );
}

export async function chooseLink(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, [...MANAGE], async ({ ws, supabase, t }) => {
    const v = await read(
      fd,
      z.object({
        start: z.uuid(),
        organisation: z.string("chooseOrganisation").min(1, "chooseOrganisation").max(200),
      }),
      t,
    );
    const { error } = await supabase.rpc("fin_link_choose", {
      p_org: ws.organisation.id,
      p_start: v.start,
      p_external_id: v.organisation,
    });
    if (error) return refuse(error, t);
    return { message: t("links.connectedNow") };
  });
}

export async function checkLink(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, [...MANAGE], async ({ ws, supabase, t }) => {
    const { link } = await read(fd, z.object({ link: z.uuid() }), t);
    const answer = orSay(
      await callAccounts(supabase, { action: "check", org: ws.organisation.id, link }),
      t,
    );
    if (answer.error === "sign_in_again") return { message: t("links.checkedLost") };
    if (answer.error)
      throw new ActionError(
        t(answer.error === "off" ? "links.checkOff" : "links.checkFailed", {
          n: answer.left ?? 0,
        }),
      );
    return { message: t("links.checkedNow", { n: answer.left ?? 0 }) };
  });
}

/**
 * Also with Finance switched off: nobody is kept in a connection. Xero is told first, while there is a key, and the link
 * ends whatever Xero says.
 */
export async function endLink(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(
    fd,
    { namespace: "finance", permissions: [...MANAGE] },
    async ({ ws, supabase, t }) => {
      if (!twoStepOk(ws)) throw new ActionError(t("errors.twoStep"));
      const { link } = await read(fd, z.object({ link: z.uuid() }), t);
      const org = ws.organisation.id;
      const answer = await callAccounts(supabase, { action: "tell_ended", org, link }, 15_000);
      const { error } = await supabase.rpc("fin_link_end", { p_org: org, p_link: link });
      if (error?.code === "22023") throw new ActionError(error.message);
      if (error) return throwDbError(error);
      return { message: t(answer?.told ? "links.ended" : "links.endedHereOnly") };
    },
  );
}

/** The business's own switch: off means that nothing is asked of the accounting software. */
export async function switchLinks(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, [...MANAGE], async ({ ws, supabase, t }) => {
    const { on } = await read(fd, z.object({ on: z.enum(["yes", "no"]) }), t);
    const { error } = await supabase.rpc("fin_links_switch", {
      p_org: ws.organisation.id,
      p_on: on === "yes",
    });
    if (error) return refuse(error, t);
    return { message: t(on === "yes" ? "links.switchedOn" : "links.switchedOff") };
  });
}
