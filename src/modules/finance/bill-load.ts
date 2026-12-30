import "server-only";
import { cache } from "react";
import type { Workspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { BILL_BUCKET } from "./bill-pages";
import type { BillPage } from "./components/bill-photo";
import type { Bill } from "./data";

export type SendChoices = {
  places: { id: string; name: string }[];
  suppliers: { id: string; name: string }[];
  deliveries: { id: string; location_id: string; supplier_id: string | null; at: string }[];
};
export type SentBill = {
  id: string;
  supplier: string | null;
  location_id: string;
  property: string;
  sent_at: string;
  status: "waiting" | "typed_in" | "not_a_bill";
  reason: string | null;
  pages: string[];
};

/** For the page of whoever sends photos: names only, and only what they sent. */
export async function loadSendBill(ws: Workspace) {
  const supabase = await createClient();
  const org = { p_org: ws.organisation.id };
  const [choices, sent] = await Promise.all([
    supabase.rpc("fin_send_bill_choices", org),
    supabase.rpc("fin_my_sent_bills", org),
  ]);
  if (choices.error) throw new Error(`Sending bills did not load (${choices.error.code})`);
  if (sent.error) throw new Error(`Sent bills did not load (${sent.error.code})`);
  return {
    choices: choices.data as unknown as SendChoices,
    sent: sent.data as unknown as SentBill[],
  };
}

export type WaitingPhoto = {
  id: string;
  location_id: string | null;
  supplier_id: string | null;
  supplier: string | null;
  batch_id: string | null;
  pages: string[];
  status: "waiting" | "not_a_bill";
  reason: string | null;
  sent_by: string | null;
  sent_at: string;
};

export const loadPhotos = cache(async (ws: Workspace, location: string | null) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_bill_photos", {
    p_org: ws.organisation.id,
    p_location: location,
  });
  if (error) throw new Error(`The photos of bills did not load (${error.code})`);
  return data as unknown as WaitingPhoto[];
});

export type OpenBill = Bill & {
  pages: string[];
  typed_by: string | null;
  sent: { by: string | null; at: string }[];
};

/** One bill with its pages; null when there is none that this person can see. */
export const loadBill = cache(async (ws: Workspace, id: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_bill", { p_org: ws.organisation.id, p_id: id });
  if (error?.code === "22023" || error?.code === "22P02") return null;
  if (error) throw new Error(`The bill did not load (${error.code})`);
  return data as unknown as OpenBill;
});

/** Links to the pages of a bill, for half an hour: as long as somebody types it in. Storage asks the database who may open them. */
const LINK_SECONDS = 1800;
export async function pageLinks(paths: string[]): Promise<BillPage[]> {
  if (!paths.length) return [];
  const supabase = await createClient();
  const { data } = await supabase.storage.from(BILL_BUCKET).createSignedUrls(paths, LINK_SECONDS);
  return paths.map((path) => ({
    url: data?.find((d) => d.path === path)?.signedUrl || null,
    pdf: path.endsWith(".pdf"),
  }));
}
