import { z } from "zod";

const checkbox = z.preprocess((v) => v === "on" || v === "1" || v === "true", z.boolean());
const text = (max: number) =>
  z.preprocess((v) => (typeof v === "string" ? v.trim() : ""), z.string().max(max));

/** The set-up form. The database checks every value again. */
export const onlineSettingsSchema = z.object({
  locationId: z.uuid(),
  enabled: checkbox,
  slug: text(48).pipe(
    z
      .string()
      .toLowerCase()
      .regex(/^(?:[a-z0-9][a-z0-9-]{1,46}[a-z0-9])?$/)
      .refine((s) => s !== "manage"),
  ),
  phone: text(30).pipe(z.string().regex(/^(?:[0-9+() ]{5,30})?$/)),
  privacyUrl: text(300).pipe(z.string().regex(/^(?:https:\/\/[^\s/?#@]+\.[^\s@]+)?$/)),
  daysAhead: z.coerce.number().int().min(1).max(180),
  minNoticeHours: z.coerce.number().int().min(0).max(72),
  cancelHours: z.coerce.number().int().min(0).max(168),
  dailyLimit: z.coerce.number().int().min(1).max(200),
  autoConfirm: checkbox,
  policy: text(2000),
  useAccent: checkbox,
  accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  theme: z.enum(["light", "dark"]),
});
export const ONLINE_FIELDS = Object.keys(onlineSettingsSchema.shape);
export type OnlineField = keyof z.infer<typeof onlineSettingsSchema>;

export const PAY_MODES = ["none", "guarantee", "deposit", "full"] as const;
export type PayMode = (typeof PAY_MODES)[number];
/** What to ask guests for. The database checks it again, with whether Stripe is ready. */
export const paySettingsSchema = z.object({
  locationId: z.uuid(),
  mode: z.enum(PAY_MODES),
  depositPercent: z.coerce.number().int().min(1).max(100),
  feePercent: z.coerce.number().int().min(0).max(50),
});

export type StripeState = "none" | "unfinished" | "ready";
export const stripeState = (account: { charges_enabled: boolean } | null): StripeState =>
  !account ? "none" : account.charges_enabled ? "ready" : "unfinished";

/** The choice shown first: a card guarantee once Stripe is ready, until the business has chosen. */
export const shownPayMode = (
  state: StripeState,
  s: { online_pay: PayMode; online_pay_set_at: string | null } | null,
): PayMode => (s?.online_pay_set_at ? s.online_pay : state === "ready" ? "guarantee" : "none");

/** Stripe's own pages only: the address goes straight into the browser. */
export const isStripePage = (value: unknown): value is string =>
  typeof value === "string" &&
  URL.canParse(value) &&
  new URL(value).protocol === "https:" &&
  new URL(value).hostname.endsWith(".stripe.com");
