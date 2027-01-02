"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import type { ActionContext } from "@/core/server-action";
import { ActionError } from "@/core/server-action";
import { finance, read, refuse } from "./action-tools";
import { callAccounts } from "./link-call";

const MANAGE = ["finance.manage", "integrations.manage"] as const;
const LINK = { link: z.uuid(), seen: z.string().min(1).max(60) };

async function save(
  { ws, supabase, t }: ActionContext,
  v: { link: string; seen: string },
  options: { reads_bank: boolean } | { bills_in: string; bills_from?: string },
) {
  const { error } = await supabase.rpc("fin_link_options", {
    p_org: ws.organisation.id,
    p_link: v.link,
    p_seen: v.seen,
    p_options: options,
  });
  if (error) return refuse(error, t);
}
/** Reads at once what was switched on. It is saved whatever comes of that: the night reads it too. */
async function readNow({ ws, supabase, t }: ActionContext, link: string) {
  const answer = await callAccounts(supabase, { action: "read", org: ws.organisation.id, link });
  return { message: t(answer?.read ? "links.money.savedRead" : "links.money.savedLater") };
}

/** Whether the bank balances of the cash flow are read from the accounting software. */
export async function saveLinkBank(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, [...MANAGE], async (ctx) => {
    const v = await read(fd, z.object({ ...LINK, on: z.enum(["yes", "no"]) }), ctx.t);
    await save(ctx, v, { reads_bank: v.on === "yes" });
    return v.on === "yes" ? readNow(ctx, v.link) : { message: ctx.t("links.money.savedBankOff") };
  });
}

/** Where this company's bills are kept, and from which day. */
export async function saveLinkBills(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, [...MANAGE], async (ctx) => {
    const v = await read(
      fd,
      z.object({ ...LINK, bills: z.enum(["taventra", "provider"]), from: z.string().optional() }),
      ctx.t,
    );
    if (v.bills === "taventra") {
      await save(ctx, v, { bills_in: "taventra" });
      return { message: ctx.t("links.money.savedBillsHere") };
    }
    const from = z.iso.date().safeParse(v.from);
    if (!from.success) throw new ActionError(ctx.t("links.money.chooseDay"));
    await save(ctx, v, { bills_in: "provider", bills_from: from.data });
    return readNow(ctx, v.link);
  });
}
