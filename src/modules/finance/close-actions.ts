"use server";

import type { ActionResult } from "@/core/action-result";
import type { Json } from "@/lib/supabase/database.types";
import { finance, read, refuse } from "./action-tools";
import { closeSetupSchema, tillSchema } from "./close-schemas";

export async function saveCloseSetup(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.manage", async ({ ws, supabase, t }) => {
    const v = await read(fd, closeSetupSchema, t);
    const { error } = await supabase.rpc("fin_save_close_setup", {
      p_org: ws.organisation.id,
      p_location: v.location,
      p_payload: v.payload as Json,
    });
    if (error) return refuse(error, t);
  });
}

export async function saveTill(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.manage", async ({ ws, supabase, t }) => {
    const v = await read(fd, tillSchema, t);
    const { error } = await supabase.rpc("fin_save_till", {
      p_org: ws.organisation.id,
      p_location: v.location,
      p_id: v.id,
      p_name: v.name,
      p_float_pence: v.float,
      p_archived: v.archived,
    });
    if (error) return refuse(error, t);
    return { message: t(v.archived ? "close.setup.tills.gone" : "close.setup.tills.saved") };
  });
}
