/** What a website visitor may see and send. Mirrors the spa_public_* functions (20261225100010 to 100030). */

export type CardMode = "guarantee" | "deposit" | "full";

/** The amounts and the exact words for one booking, worked out by the database. */
export type Quote =
  | { mode: "none"; amount_pence: 0; agreed_pence: 0; terms: null }
  | { mode: CardMode; amount_pence: number; agreed_pence: number; terms: string };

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
  /** What guests are asked for; "none" also while the spa's Stripe account cannot take payments. */
  payment: "none" | CardMode;
  items: OnlineItem[];
};

export type GuestBooking = {
  spa: string;
  phone: string | null;
  policy: string | null;
  accent: string | null;
  theme: "light" | "dark" | null;
  demo: boolean;
  /** null until there is a booking */
  ref: string | null;
  status:
    | "requested"
    | "confirmed"
    | "completed"
    | "cancelled"
    | "no_show"
    | "awaiting_payment"
    | "payment_checking"
    | "payment_ended"
    | "payment_refunded";
  party: number;
  total_pence: number;
  items: { name: string; starts_at: string; minutes: number }[] | null;
  cancel_by: string;
  can_cancel: boolean;
  cancelled_by: "guest" | "spa" | null;
  /** The spa's page name, only while there is no booking yet. */
  slug?: string | null;
  hold_until?: string;
  payment?: {
    mode: CardMode;
    amount_pence: number;
    terms_amount_pence: number;
    terms: string;
    refund_pence: number;
    fee_pence: number;
  } | null;
};

export type OnlineError =
  "gone" | "busy" | "closed" | "price" | "check" | "late" | "payment" | "invalid" | "generic";

export type Outcome<T> = ({ ok: true } & T) | { ok: false; error: OnlineError };
/** `ref` is missing while the time is only held for a payment. */
export type Booked = {
  ref?: string;
  status: "requested" | "confirmed" | "awaiting_payment";
  token: string;
};
