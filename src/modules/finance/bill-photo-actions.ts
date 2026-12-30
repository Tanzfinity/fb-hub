"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { invalidInput, runAction } from "@/core/server-action";
import { finance, read, refuse } from "./action-tools";
import { MAX_PAGES } from "./bill-pages";
import { blank } from "./schemas";

const sendSchema = z.object({
  clientId: z.uuid(),
  location: z.uuid(),
  supplier: z.uuid().nullable(),
  delivery: z.uuid().nullable(),
  pages: z.array(z.string().max(200)).min(1).max(MAX_PAGES),
});

/**
 * Sends the photos of one bill to the office. Without two-step sign-in, like handing in a count: the person is shown only what
 * they sent, and never an amount. A bill that is sent twice is stored once.
 */
export async function sendBillPhotos(
  entry: { orgSlug: string } & z.input<typeof sendSchema>,
): Promise<ActionResult> {
  const parsed = sendSchema.safeParse(entry);
  return runAction(
    { orgSlug: String(entry?.orgSlug ?? "") },
    { namespace: "finance", module: "finance", permissions: ["finance.send_bill"] },
    async ({ ws, supabase, t }) => {
      if (!parsed.success) return invalidInput();
      const v = parsed.data;
      const { error } = await supabase.rpc("fin_send_bill", {
        p_org: ws.organisation.id,
        p_location: v.location,
        p_client_id: v.clientId,
        p_payload: { pages: v.pages, supplier_id: v.supplier, batch_id: v.delivery },
      });
      if (error) return refuse(error, t);
      return { message: t("bills.send.sent") };
    },
  );
}

const asideSchema = z.object({
  photo: z.uuid(),
  reason: z.preprocess(blank, z.string().min(2, "notBillReason").max(300, "notBillReason")),
});

/** "This is not a bill": the reason is shown to whoever sent it. */
export async function setPhotoAside(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const v = await read(fd, asideSchema, t);
    const { error } = await supabase.rpc("fin_set_photo_aside", {
      p_org: ws.organisation.id,
      p_id: v.photo,
      p_reason: v.reason,
    });
    if (error) return refuse(error, t);
    return { message: t("bills.photos.aside") };
  });
}

export async function takePhotoBack(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const v = await read(fd, z.object({ photo: z.uuid() }), t);
    const { error } = await supabase.rpc("fin_set_photo_aside", {
      p_org: ws.organisation.id,
      p_id: v.photo,
      p_reason: null,
    });
    if (error) return refuse(error, t);
    return { message: t("bills.photos.back") };
  });
}
