"use server";

import type { ActionResult } from "@/core/action-result";
import type { Json } from "@/lib/supabase/database.types";
import { finance, read, refuse } from "./action-tools";
import { billSetupSchema } from "./bill-setup-schema";

export async function saveBillSetup(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.manage", async ({ ws, supabase, t }) => {
    const v = await read(fd, billSetupSchema, t);
    const { error } = await supabase.rpc("fin_save_bill_setup", {
      p_org: ws.organisation.id,
      p: v as Json,
    });
    if (error) return refuse(error, t);
  });
}
