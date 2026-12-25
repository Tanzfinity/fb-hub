import type { SheetSection } from "../constants";

export const DOCUMENT_KINDS = ["proposal", "contract"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const isKind = (v: unknown): v is DocumentKind => DOCUMENT_KINDS.includes(v as DocumentKind);

/** What stands between a document and its acceptance (mirrors private.ev_document_state). */
export type DocumentState =
  "open" | "accepted" | "withdrawn" | "replaced" | "changed" | "past" | "expired";

/** What stops a draft from being sent, in the order the database checks (private.ev_document_build). */
export const MISSING = [
  "seller",
  "terms",
  "client",
  "lines",
  "total",
  "payments",
  "dates",
  "valid_until",
] as const;
export type Missing = (typeof MISSING)[number];

export type Payment = { due_on: string; amount_pence: number };
export type DraftContent = {
  client_name: string | null;
  client_company: string | null;
  client_address: string | null;
  guests: number;
  minimum: number | null;
  valid_until: string | null;
  notes: string | null;
  deposit_pence: number | null;
  deposit_due_on: string | null;
  payments: Payment[];
  lines: {
    name: string;
    note: string | null;
    section: SheetSection;
    per_person: boolean;
    quantity: number | null;
    price_pence: number;
    vat_bp: number | null;
  }[];
};

/** A document as it was sent: every figure was worked out in the database and never changes. */
export type DocumentContent = {
  kind: DocumentKind;
  seller: {
    name: string;
    address: string;
    phone: string;
    email: string | null;
    privacy_url: string | null;
  } | null;
  client: { name: string | null; company: string | null; address: string | null };
  event: {
    title: string;
    type: string;
    starts_at: string;
    ends_at: string;
    venue: string;
    room: string | null;
  };
  guests: number;
  minimum: number | null;
  valid_until: string | null;
  notes: string | null;
  lines: {
    name: string;
    note: string | null;
    per_person: boolean;
    quantity: number;
    price_pence: number;
    vat_bp: number | null;
    total_pence: number;
  }[];
  total_pence: number;
  vat: {
    show_ex_vat: boolean;
    net_pence: number;
    vat_pence: number;
    rates: { vat_bp: number | null; gross_pence: number; net_pence: number; vat_pence: number }[];
  } | null;
  deposit_pence: number | null;
  deposit_due_on: string | null;
  payments: Payment[];
  balance_pence: number;
  terms: { version: number; sections: { heading: string; text: string }[] } | null;
};
export type Preview = DocumentContent & {
  missing: Missing[];
  /** The code of what was read: sending is refused when anything in it differs by then. */
  check: string;
};

export type Acceptance = { name: string; on: string; at: string; how: "online" | "paper" };

/** What the organiser's page gets for a link (ev_public_document). */
export type PublicDocument = {
  state: DocumentState;
  kind: DocumentKind;
  version: number;
  issued_at: string;
  venue: string;
  phone: string;
  demo: boolean;
  newer: boolean;
  fingerprint?: string;
  content?: DocumentContent;
  accepted?: Acceptance;
};
export type AcceptError = "gone" | "late" | "busy" | "check" | "name" | "generic";

export const STATE_TONE = {
  open: "info",
  accepted: "success",
  withdrawn: "neutral",
  replaced: "neutral",
  changed: "danger",
  past: "neutral",
  expired: "warning",
} as const satisfies Record<DocumentState, string>;
