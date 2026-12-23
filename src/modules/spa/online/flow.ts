/** The guest's booking, step by step. No React and no network here, so every rule can be tested. */
import type { Booked, OnlineError, OnlineItem, PublicMenu, Quote } from "./types";

/** In order. "pay" is only for spas that ask for a card. */
export const STEPS = ["choose", "when", "details", "pay"] as const;
/** "card": the time is held and the guest is on Stripe's page. */
export type Step = (typeof STEPS)[number] | "card" | "done";
export const stepsFor = (payment: PublicMenu["payment"]) =>
  payment === "none" ? STEPS.slice(0, 3) : STEPS;
export type Guest = { name: string; email: string; phone: string };

export type FlowState = {
  step: Step;
  item: OnlineItem | null;
  party: number;
  /** yyyy-mm-dd, London */
  on: string;
  /** null while loading */
  times: string[] | null;
  startsAt: string | null;
  guest: Guest;
  sending: boolean;
  error: OnlineError | null;
  /** What the guest has to agree to, once their details are in. */
  quote: Quote | null;
  booked: Booked | null;
  /** Stripe's page for this guest */
  payUrl: string | null;
};

export type FlowEvent =
  | { type: "choose"; item: OnlineItem; party: number }
  | { type: "party"; party: number }
  | { type: "day"; on: string }
  | { type: "times"; on: string; times: string[] }
  | { type: "time"; startsAt: string }
  | { type: "guest"; guest: Guest }
  | { type: "back"; step: Step }
  | { type: "send" }
  | { type: "failed"; error: OnlineError }
  | { type: "quote"; quote: Quote }
  | { type: "booked"; booked: Booked; payUrl?: string };

export const startFlow = (today: string): FlowState => ({
  step: "choose",
  item: null,
  party: 1,
  on: today,
  times: null,
  startsAt: null,
  guest: { name: "", email: "", phone: "" },
  sending: false,
  error: null,
  quote: null,
  booked: null,
  payUrl: null,
});

const within = (item: OnlineItem, party: number) =>
  Math.min(item.party_max, Math.max(item.party_min, party));

export function flowReducer(s: FlowState, e: FlowEvent): FlowState {
  const fresh = { times: null, startsAt: null, error: null };
  switch (e.type) {
    case "choose":
      return { ...s, ...fresh, step: "when", item: e.item, party: within(e.item, e.party) };
    case "party":
      return s.item ? { ...s, ...fresh, party: within(s.item, e.party) } : s;
    case "day":
      return { ...s, ...fresh, on: e.on };
    case "times":
      return e.on === s.on ? { ...s, times: e.times } : s;
    case "time":
      return { ...s, step: "details", startsAt: e.startsAt, error: null };
    case "guest":
      return { ...s, guest: e.guest };
    case "back":
      return { ...s, step: e.step, error: null };
    case "quote":
      return { ...s, sending: false, step: "pay", quote: e.quote };
    case "send":
      return s.sending ? s : { ...s, sending: true, error: null };
    case "failed":
      return e.error === "gone"
        ? { ...s, ...fresh, sending: false, step: "when", error: "gone" }
        : // a new price is chosen again from the refreshed list, never accepted silently
          { ...s, sending: false, error: e.error, step: e.error === "price" ? "choose" : s.step };
    case "booked":
      return {
        ...s,
        sending: false,
        error: null,
        step: e.payUrl ? "card" : "done",
        booked: e.booked,
        payUrl: e.payUrl ?? null,
      };
  }
}

export const totalPence = (s: Pick<FlowState, "item" | "party">) =>
  s.item ? s.item.price_pence * s.party : 0;

export const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Up to seven days from `first`, none after `last`. */
export const weekFrom = (first: string, last: string) =>
  Array.from({ length: 7 }, (_, i) => addDays(first, i)).filter((d) => d <= last);

const LONDON = "Europe/London";
export const londonToday = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: LONDON, dateStyle: "short" }).format(now);
export const timeText = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: LONDON,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
export const dateText = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: LONDON,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(iso));
/** Noon UTC is the same calendar day in London all year. */
export const dayIso = (day: string) => `${day}T12:00:00Z`;

export function byPartOfDay(times: string[]) {
  const parts = { morning: [], afternoon: [], evening: [] } as Record<
    "morning" | "afternoon" | "evening",
    string[]
  >;
  for (const t of times) {
    const hour = Number(timeText(t).slice(0, 2));
    parts[hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"].push(t);
  }
  return (["morning", "afternoon", "evening"] as const)
    .map((part) => ({ part, times: parts[part] }))
    .filter((g) => g.times.length > 0);
}
