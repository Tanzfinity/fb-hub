"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, type ActionContext } from "@/core/server-action";
import { finance, read, refuse } from "./action-tools";
import { callAccounts } from "./link-call";

const MANAGE = ["finance.manage", "integrations.manage"] as const;
const one = z.object({ bill: z.uuid(), seen: z.string().min(1).max(60) });

/** They go at once, since somebody waits. It is saved whatever comes of that: the next round takes what is left. */
async function goNow({ ws, supabase, t }: ActionContext, bills: string[]): Promise<ActionResult> {
  const answer = await callAccounts(
    supabase,
    { action: "send", org: ws.organisation.id, bills },
    90_000,
  );
  return { message: t(answer?.sent ? "sends.askedNow" : "sends.askedLater", { n: bills.length }) };
}

/** "Send to Xero": one bill, or those that were ticked. All of them or none. */
export async function sendBills(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async (ctx) => {
    const { ws, supabase, t } = ctx;
    const bills = z.array(z.uuid()).min(1).max(50).safeParse(fd.getAll("bill"));
    if (!bills.success) throw new ActionError(t("sends.tickSome"));
    const { error } = await supabase.rpc("fin_send_bills", {
      p_org: ws.organisation.id,
      p_bills: bills.data,
    });
    if (error) return refuse(error, t);
    return goNow(ctx, bills.data);
  });
}

const ANSWER = /^(same|not_same|mixed_vat|part|account|supplier|no_vat):([!-~][ -~]{0,199})$/;
/** The answer to the question of one bill, for the question as it was on the page. */
export async function answerSend(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async (ctx) => {
    const { ws, supabase, t } = ctx;
    const v = await read(fd, one.extend({ answer: z.string().optional() }), t);
    const [, key, value] = ANSWER.exec(v.answer ?? "") ?? [];
    if (!key) throw new ActionError(t("sends.choose"));
    const { error } = await supabase.rpc("fin_send_answer", {
      p_org: ws.organisation.id,
      p_bill: v.bill,
      p_seen: v.seen,
      p_answer: { [key]: value === "true" ? true : value === "new" ? null : value },
    });
    if (error) return refuse(error, t);
    return key === "same" ? { message: t("sends.joined") } : goNow(ctx, [v.bill]);
  });
}

/** "I have added it in Xero myself". */
export async function closeSend(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const v = await read(fd, one, t);
    const { error } = await supabase.rpc("fin_send_close", {
      p_org: ws.organisation.id,
      p_bill: v.bill,
      p_seen: v.seen,
    });
    if (error) return refuse(error, t);
    return { message: t("sends.closed") };
  });
}

/** "I have looked at it": it holds until one of the facts changes. */
export async function lookedAtSend(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const v = await read(
      fd,
      z.object({
        bill: z.uuid(),
        kind: z.string().min(1).max(40),
        stamp: z.string().min(1).max(64),
      }),
      t,
    );
    const { error } = await supabase.rpc("fin_send_looked", {
      p_org: ws.organisation.id,
      p_bill: v.bill,
      p_kind: v.kind,
      p_stamp: v.stamp,
    });
    if (error) return refuse(error, t);
    return { message: t("sends.looked") };
  });
}

/** Whether approved bills of a company go there, and from which day. Nothing is sent by saving this: the next round does. */
export async function saveLinkSend(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, [...MANAGE], async ({ ws, supabase, t }) => {
    const v = await read(
      fd,
      z.object({
        link: z.uuid(),
        seen: z.string().min(1).max(60),
        send: z.enum(["yes", "no"]),
        from: z.string().max(20).optional(),
      }),
      t,
    );
    const on = v.send === "yes";
    if (on && !z.iso.date().safeParse(v.from).success)
      throw new ActionError(t("links.send.chooseDay"));
    const { error } = await supabase.rpc("fin_link_options", {
      p_org: ws.organisation.id,
      p_link: v.link,
      p_seen: v.seen,
      p_options: on ? { can_send: true, send_from: v.from } : { can_send: false },
    });
    if (error) return refuse(error, t);
    return { message: t(on ? "links.send.savedOn" : "links.send.savedOff") };
  });
}
