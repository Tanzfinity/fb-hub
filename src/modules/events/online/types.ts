import type { EventType } from "../constants";

/** What a website visitor may see and send. Mirrors the ev_public_* functions (20261230100010). */
export type PublicForm = {
  venue: string;
  business: string;
  phone: string;
  intro: string | null;
  privacy_url: string;
  accent: string | null;
  theme: "light" | "dark";
  demo: boolean;
};

export type EnquiryValues = {
  eventType: EventType | "";
  wantedOn: string;
  flexible: boolean;
  startTime: string;
  guests: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  message: string;
};
export type EnquiryField = Exclude<keyof EnquiryValues, "flexible">;
export type EnquiryError = "busy" | "closed" | "check" | "invalid" | "generic";
export type Outcome<T> = ({ ok: true } & T) | { ok: false; error: EnquiryError };
