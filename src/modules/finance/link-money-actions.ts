"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError } from "@/core/server-action";
import { finance, read, refuse } from "./action-tools";
import { callAccounts } from "./link-call";

const MANAGE = ["finance.manage", "integrations.manage"] as const;
const PLACE = z.enum(["taventra", "provider"]);
const YES = z.enum(["yes", "no"]);
const choices = z.object({
  link: z.uuid(),
  seen: z.string().min(1).max(60),
  bank: YES,
  bankWas: YES,
  bills: PLACE,
  billsWas: PLACE,
  from: z.string().max(20).optional(),
  fromWas: z.string().max(20),
});

/**
 * Whether the cash flow reads this company's bank balances, and where its bills are kept. One form for both, because what is
 * switched on is read at once, and Xero is not read again within minutes. Only what changed is sent.
 */
export async function saveLinkMoney(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, [...MANAGE], async ({ ws, supabase, t }) => {
    const v = await read(fd, choices, t);
    const there = v.bills === "provider";
    const from = z.iso.date().safeParse(v.from);
    if (there && !from.success) throw new ActionError(t("links.money.chooseDay"));
    const bank = v.bank !== v.bankWas;
    const bills = v.bills !== v.billsWas || (there && v.from !== v.fromWas);
    if (!bank && !bills) return { message: t("links.money.saved") };
    const org = ws.organisation.id;
    const { error } = await supabase.rpc("fin_link_options", {
      p_org: org,
      p_link: v.link,
      p_seen: v.seen,
      p_options: {
        ...(bank ? { reads_bank: v.bank === "yes" } : {}),
        ...(bills ? { bills_in: v.bills, ...(there ? { bills_from: v.from } : {}) } : {}),
      },
    });
    if (error) return refuse(error, t);
    // It is saved whatever comes of the reading: the night reads it too.
    if ((bank && v.bank === "yes") || (bills && there)) {
      const answer = await callAccounts(supabase, { action: "read", org, link: v.link });
      return { message: t(answer?.read ? "links.money.savedRead" : "links.money.savedLater") };
    }
    return { message: t(bills ? "links.money.savedBillsHere" : "links.money.saved") };
  });
}
