import type { LetterContent, LetterKind } from "./content";

export type LetterState = "draft" | "sent" | "signed" | "refused" | "replaced";

/** What `hr_letter()` and `hr_my_letter()` return. */
export type Letter = {
  id: string;
  kind: LetterKind;
  state: LetterState;
  content: LetterContent;
  fingerprint: string;
  person: string;
  sent_at: string | null;
  signed_for_by: string | null;
  signed_name: string | null;
  signed_at: string | null;
  opened_at: string | null;
  closed_at: string | null;
  notes: { from_person: boolean; by_name: string; body: string; at: string }[];
};
export type HrLetter = Letter & {
  membership_id: string;
  updated_at: string;
  replaces_id: string | null;
  /** The reader's own letter: somebody else prepares and sends it. */
  mine: boolean;
};
export type MyLetter = Letter & { password_first: boolean };

export type LetterRow = {
  id: string;
  membership_id: string;
  name: string;
  kind: LetterKind;
  state: LetterState;
  sent_at: string | null;
  signed_at: string | null;
  updated_at: string;
  opened: boolean;
  /** The last word is the person's: an answer is owed. */
  asked: boolean;
};
export type Unsigned = {
  membership_id: string;
  name: string;
  starts_on: string | null;
  waiting: boolean;
};
export type LetterTemplate = {
  id: string;
  name: string;
  version: number;
  kind: LetterKind;
  content: LetterContent;
};
