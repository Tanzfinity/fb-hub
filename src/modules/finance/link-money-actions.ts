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
      // asked a moment ago, or often enough today: that says when it is read
      if (answer?.error === "refused" && answer.message)
        return { message: t("links.money.savedBut", { why: answer.message }) };
      return { message: t(answer?.read ? "links.money.savedRead" : "links.money.savedLater") };
    }
    return { message: t(bills ? "links.money.savedBillsHere" : "links.money.saved") };
  });
}

/** Every typed account that could be one in the accounting software: which one it is, that it isn't there, or that it is not in use. */
export async function sortAccounts(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.cash", async ({ ws, supabase, t }) => {
    const { company } = await read(fd, z.looseObject({ company: z.uuid() }), t);
    const answers = [...fd.entries()]
      .filter(([key]) => key.startsWith("is_"))
      .map(([key, value]) => {
        const account = z.uuid().safeParse(key.slice(3));
        const is = z.union([z.enum(["not", "closed"]), z.uuid()]).safeParse(value);
        if (!account.success || !is.success) throw new ActionError(t("links.money.sort.choose"));
        const here = is.data === "not" || is.data === "closed";
        return {
          account: account.data,
          is: here ? is.data : "there",
          there: here ? null : is.data,
        };
      });
    if (!answers.length) throw new ActionError(t("links.money.sort.choose"));
    const { error } = await supabase.rpc("fin_link_sort_accounts", {
      p_org: ws.organisation.id,
      p_company: company,
      p_answers: answers,
    });
    if (error) return refuse(error, t);
    return { message: t("links.money.sort.saved") };
  });
}
