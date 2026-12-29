"use server";

import type { ActionResult } from "@/core/action-result";
import { runAction, throwDbError } from "@/core/server-action";
import { POLICIES, policyBody } from "./policies";

/** The policy pack as ordinary SOP drafts: approval, versions and read lists work as always. Never published here, never added twice. */
export async function addPolicyPack(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: "hr.policies", module: "sop_library", permissions: ["sops.edit"] },
    async ({ ws, supabase, t }) => {
      const { data, error } = await supabase.rpc("sop_add_starters", {
        p_org: ws.organisation.id,
        p_category: t("category"),
        p_items: POLICIES.map((p) => ({ key: p.key, title: p.title, body: policyBody(p) })),
      });
      if (error) await throwDbError(error);
      return { message: data ? t("added", { n: data }) : t("nothing") };
    },
  );
}
