/** What a website visitor may see and send. Mirrors the spa_public_* functions (20261225100010 to 100030). */

export type OnlineItem = {
  /** t:<treatment id> or p:<package id> */
  key: string;
  kind: "treatment" | "package";
  name: string;
  category: string | null;
  description: string | null;
  inclusions: string | null;
  treatments: string[] | null;
  minutes: number;
  /** For each guest, VAT included. */
  price_pence: number;
  party_min: number;
  party_max: number;
  consultation: boolean;
};

export type PublicMenu = {
  spa: string;
  business: string;
  phone: string;
  policy: string | null;
  privacy_url: string;
  accent: string | null;
  theme: "light" | "dark";
  days_ahead: number;
  cancel_hours: number;
  /** True when staff accept each booking; false when bookings are confirmed at once. */
  request: boolean;
  demo: boolean;
  /** Place for card payments: docs/superpowers/plans/2026-12-23-spa-online-payments.md */
  payment: "none";
  items: OnlineItem[];
};

export type GuestBooking = {
  spa: string;
  phone: string | null;
  policy: string | null;
  accent: string | null;
  theme: "light" | "dark" | null;
  demo: boolean;
  ref: string;
  status: "requested" | "confirmed" | "completed" | "cancelled" | "no_show";
  party: number;
  total_pence: number;
  items: { name: string; starts_at: string; minutes: number }[] | null;
  cancel_by: string;
  can_cancel: boolean;
  cancelled_by: "guest" | "spa" | null;
};

export type OnlineError =
  "gone" | "busy" | "closed" | "price" | "check" | "late" | "invalid" | "generic";

export type Outcome<T> = ({ ok: true } & T) | { ok: false; error: OnlineError };
export type Booked = { ref: string; status: "requested" | "confirmed"; token: string };
