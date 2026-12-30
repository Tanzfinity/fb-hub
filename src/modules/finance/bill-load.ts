import "server-only";
import { cache } from "react";
import type { Workspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import type { CheckLine, Claim } from "./bill-check";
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

/** Whether this person can approve a bill, and why not (migration 20270119100070). */
export type ApprovalWhy = "yes" | "alone" | "over" | "author" | "photo" | "cant";
export type BillStep = {
  step: "sent" | "changed" | "approved" | "sent_back";
  by: string | null;
  at: string;
  note: string | null;
  pence: number;
};
export type BillToApprove = {
  id: string;
  location_id: string | null;
  supplier_name: string;
  reference: string | null;
  bill_date: string;
  due_date: string | null;
  is_credit: boolean;
  pence: number;
  approval: "waiting" | "sent_back";
  why: ApprovalWhy;
  mine: boolean;
  waits_for: string[] | null;
  /** Beside a delivery, and on how many lines the two differ. */
  checked: boolean;
  differences: number;
};
export const canApproveIt = (b: { approval: string; why: ApprovalWhy }) =>
  b.approval === "waiting" && (b.why === "yes" || b.why === "alone");

/** Bills that wait for approval, the first due first: also those that this person can't approve, with the reason. */
export const loadToApprove = cache(async (ws: Workspace, location: string | null) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_bills_to_approve", {
    p_org: ws.organisation.id,
    p_location: location,
  });
  if (error) throw new Error(`The bills to approve did not load (${error.code})`);
  return data as unknown as BillToApprove[];
});

export type OpenBill = Bill & {
  pages: string[];
  typed_by: string | null;
  sent: { by: string | null; at: string }[];
  /** Beside its deliveries, line by line. */
  lines: BilledLine[];
  deliveries: {
    batch_id: string;
    at: string;
    reference: string | null;
    ordered_on: string | null;
  }[];
  repair: {
    job_id: string;
    title: string;
    estimate_pence: number | null;
    counts_in: string;
    fixed_at: string | null;
  } | null;
  /** A credit note: the credits that it closes. */
  closes: { id: string; pence: number; bill_id: string; item: string }[];
  /** The smallest difference that the business wants to be asked about. */
  ask_over_pence: number;
  /** Stock or Repairs counts it, so the bill corrects that figure. */
  counted: boolean;
  approved_alone: boolean;
  /** The most that this person can approve; null: any amount. `together`: bills of the supplier from the same day. */
  limit_pence: number | null;
  together: number;
  together_pence: number;
  why: ApprovalWhy;
  /** Who else can approve it, at most three names. */
  waits_for: string[] | null;
  steps: BillStep[];
  /** Differences that count later, because the month of the delivery was closed. */
  late: { month: string; delivered_in: string; pence: number }[];
};
export type BilledLine = {
  line_id: string;
  movement_id: string;
  item_id: string;
  name: string;
  unit: string;
  by_order: boolean;
  /** Ordered, arrived and billed, as text: the database's own decimals. */
  quantities: [string | null, string, string];
  /** What it was ordered at (or its usual price) and what is on the bill, in pence with up to four decimals. */
  prices: [string, string];
  net_pence: number;
  short_pence: number;
  price_pence: number;
  decision: "accept" | "credit" | null;
  claims: Claim[];
};
export const checkLineOf = (l: BilledLine): CheckLine => ({
  ordered: l.quantities[0],
  price: l.prices[0],
  arrived: l.quantities[1],
  billed: l.quantities[2],
  billedPrice: l.prices[1],
});

/** A delivery with a line that is on no bill. */
export type OpenDelivery = {
  batch_id: string;
  location_id: string;
  supplier: string | null;
  reference: string | null;
  at: string;
  /** The kind of cost that most of it is. */
  line: string;
  lines: number;
  billed: number;
  /** What has not been billed, without VAT. */
  pence: number;
  counted: boolean;
  /** Longer than the business said it may take. */
  waits: boolean;
  ordered_on: string | null;
};
export type OpenRepair = {
  job_id: string;
  location_id: string;
  title: string;
  fixed_on: string | null;
  estimate_pence: number | null;
};
export type CreditToChase = {
  id: string;
  bill_id: string;
  location_id: string;
  supplier: string;
  reference: string | null;
  item: string;
  unit: string;
  part: "short" | "price";
  quantity: number;
  pence: number;
  asked_on: string;
};

export const loadDeliveries = cache(async (ws: Workspace, location: string | null) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_open_deliveries", {
    p_org: ws.organisation.id,
    p_location: location,
  });
  if (error) throw new Error(`Deliveries did not load (${error.code})`);
  return data as unknown as OpenDelivery[];
});
export const loadCredits = cache(async (ws: Workspace, location: string | null) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_credits_to_chase", {
    p_org: ws.organisation.id,
    p_location: location,
  });
  if (error) throw new Error(`Credits did not load (${error.code})`);
  return data as unknown as CreditToChase[];
});
/** Everything that a bill can be joined to, at the places this person can see. */
export async function loadJoins(ws: Workspace) {
  const supabase = await createClient();
  const [deliveries, credits, repairs] = await Promise.all([
    loadDeliveries(ws, null),
    loadCredits(ws, null),
    supabase.rpc("fin_open_repairs", { p_org: ws.organisation.id, p_location: null }),
  ]);
  if (repairs.error) throw new Error(`Repairs did not load (${repairs.error.code})`);
  return { deliveries, credits, repairs: repairs.data as unknown as OpenRepair[] };
}
export type Joins = Awaited<ReturnType<typeof loadJoins>>;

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

export type BillSetup = {
  settings: {
    /** Empty: no bill needs approval. */
    approve_from: string | null;
    small_pence: number | null;
    needs_photo: boolean;
    ask_over_pence: number;
    remind_days: number;
  };
  /** What the person who looks may approve; nobody gives more than their own. */
  mine: { allowed: boolean; max_pence: number | null };
  /** The roles that may approve bills. `fixed`: the Owner, any amount. */
  roles: {
    id: string;
    name: string;
    allowed: boolean;
    max_pence: number | null;
    fixed: boolean;
  }[];
  /** The roles that can send a photo. */
  senders: string[];
};
export async function loadBillSetup(ws: Workspace): Promise<BillSetup> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_bill_setup", { p_org: ws.organisation.id });
  if (error) throw new Error(`Bills set-up did not load (${error.code})`);
  return data as unknown as BillSetup;
}
