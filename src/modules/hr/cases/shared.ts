/** Speak up and cases: words, shapes and the small rules the form follows. Pure. */
export const REPORT_KINDS = ["harassment", "grievance", "whistleblowing", "other"] as const;
export const CASE_KINDS = [
  "harassment",
  "grievance",
  "disciplinary",
  "whistleblowing",
  "other",
] as const;
export const HANDLER_DOES = ["handles", "looks_into", "meeting", "appeal", "helps"] as const;
export const PERSON_ROLES = ["about", "raised_by", "witness"] as const;
export type CaseKind = (typeof CASE_KINDS)[number];
export type HandlerDoes = (typeof HANDLER_DOES)[number];
export type StepKey =
  "received" | "answered" | "looked_into" | "meeting" | "decision" | "appeal";

export const CASE_FILES_BUCKET = "hr-case-files";
export const CASE_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const CASE_FILE_EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** acas.org.uk/contact, read 29/12/2026 [V]. */
export const ACAS_PHONE = "0300 123 1100";

export type Reader = { user_id: string; name: string; role: string };
export type ReadersAnswer = {
  on: boolean;
  nameless: boolean;
  readers: Reader[];
  outside_name: string | null;
  outside_phone: string | null;
};
export type Colleague = { userId: string; name: string; role: string };
/** Somebody the report is about: chosen from the list, or a name that was typed. */
export type Named = { user_id: string; name: string } | { name: string };

export type ReportMessage = { mine: boolean; by: string | null; text: string; on: string };
export type Report = {
  id: string | null;
  kind: (typeof REPORT_KINDS)[number];
  sent_on: string;
  nameless: boolean;
  state: "sent" | "reading" | "closed";
  reader: string;
  reader_reads: boolean;
  read_by_nobody: boolean;
  messages: ReportMessage[];
};

export type CaseRow = {
  id: string;
  kind: CaseKind;
  state: "open" | "closed";
  opened_on: string;
  closed_on: string | null;
  location_id: string | null;
  origin: "handler" | "report";
  nameless: boolean;
  new: boolean;
  next_on: string | null;
};
export type CaseStep = {
  id: string;
  key: StepKey | null;
  title: string | null;
  on: string | null;
  by: string | null;
  by_name: string | null;
  done: boolean;
  same_person: boolean;
  suggested: string | null;
};
export type CasePerson = { id: string; name: string; here?: boolean };
export type CaseFile = {
  id: string;
  kind: CaseKind;
  state: "open" | "closed";
  origin: "handler" | "report";
  nameless: boolean;
  opened_on: string;
  closed_on: string | null;
  location: string | null;
  held: boolean;
  about: CasePerson[];
  raised_by: CasePerson[];
  witnesses: CasePerson[];
  handlers: { user_id: string; name: string; does: HandlerDoes; me: boolean; able: boolean }[];
  can_add: { user_id: string; name: string }[];
  steps: CaseStep[];
  notes: { id: string; text: string; by: string; at: string }[];
  files: { id: string; title: string; mime: string; by: string; on: string }[];
  messages: ReportMessage[];
  can_message: boolean;
  log: { by: string | null; what: string; detail: string | null; on: string; at: string | null }[];
};

const words = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/**
 * True when what was typed can mean this person: "amelia", "Hart" and "Amelia Hart (HR)" all mean
 * Amelia Hart. Too careful on purpose: a wrong "yes" only takes a reader off the list.
 */
export function canMean(typed: string, name: string) {
  const a = words(typed);
  const b = words(name);
  if (!a.length || !b.length) return false;
  return a.every((w) => b.includes(w)) || b.every((w) => a.includes(w));
}

/** The people who can still be asked to read it: nobody it is about. */
export function readersLeft(readers: readonly Reader[], about: readonly Named[]) {
  return readers.filter(
    (r) =>
      !about.some((p) => ("user_id" in p ? p.user_id === r.user_id : canMean(p.name, r.name))),
  );
}

/** The text names the person who would read it. */
export function writesAbout(text: string, reader: string) {
  const first = words(reader)[0];
  return Boolean(first && first.length > 1 && words(text).includes(first));
}

/** What the box "Who is it about?" says, with a name still in the box that nobody pressed Add for. */
export function namedPeople(
  chosen: readonly Named[],
  typed: string,
  colleagues: readonly Colleague[],
): Named[] {
  const name = typed.replace(/\s+/g, " ").trim();
  if (name.length < 2) return [...chosen];
  return [...chosen, toNamed(name, colleagues)];
}

/** One colleague with exactly this name is that colleague; two, or nobody, stay a name. */
export function toNamed(name: string, colleagues: readonly Colleague[]): Named {
  const wanted = words(name).join(" ");
  const same = colleagues.filter((c) => words(c.name).join(" ") === wanted);
  return same.length === 1 ? { user_id: same[0].userId, name: same[0].name } : { name };
}
