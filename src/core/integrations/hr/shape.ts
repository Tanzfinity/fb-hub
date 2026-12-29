// The one layout for companies that HR works with: payroll, pension, job boards, applicant
// systems and health schemes. Every company of a kind gets the same fields; a company's own names
// are its provider's business. Mirrors private.hr_partner_shape (20270117080200), which decides
// what may leave; shape.test.ts compares the two. Needs no server-only code or "@/" alias: the
// sync worker loads it under Deno.
//
// There is no field for a bank account, and none may be added.

/** Goes up when a field is added, removed or changes its meaning. Also written in every file. */
export const SHAPE_VERSION = 1;

export const HR_KINDS = [
  "payroll",
  "pension",
  "job_board",
  "applicant_system",
  "health_scheme",
] as const;
export type HrKind = (typeof HR_KINDS)[number];
export const isHrKind = (k: string): k is HrKind => (HR_KINDS as readonly string[]).includes(k);

export type Direction = "out" | "in";
/** needed: nothing works without it. sensitive: allowed one by one, with a warning. */
export type FieldClass = "needed" | "ordinary" | "sensitive";
export type FieldType = "text" | "date" | "minutes" | "pence" | "days" | "word";
export type Field = { key: string; class: FieldClass; type: FieldType };

const f = (key: string, cls: FieldClass, type: FieldType): Field => ({ key, class: cls, type });

const jobOut = [
  f("vacancy_ref", "needed", "text"),
  f("title", "needed", "text"),
  f("about", "needed", "text"),
  f("place", "needed", "text"),
  f("hours", "ordinary", "text"),
  f("pay", "ordinary", "text"),
  f("link", "ordinary", "text"),
];
const applicantIn = [
  f("vacancy_ref", "needed", "text"),
  f("applicant_ref", "ordinary", "text"),
  f("name", "ordinary", "text"),
  f("email", "ordinary", "text"),
  f("phone", "ordinary", "text"),
];
const stateIn = [
  f("person_ref", "needed", "text"),
  f("state", "needed", "word"),
  f("state_on", "needed", "date"),
];

export const HR_SHAPE: Record<HrKind, Record<Direction, readonly Field[]>> = {
  payroll: {
    out: [
      f("person_ref", "needed", "text"),
      f("name", "needed", "text"),
      f("payroll_number", "needed", "text"),
      f("start_on", "ordinary", "date"),
      f("end_on", "ordinary", "date"),
      f("worked_minutes", "ordinary", "minutes"),
      f("holiday_minutes", "ordinary", "minutes"),
      f("bonus_pence", "ordinary", "pence"),
      f("tips_pence", "ordinary", "pence"),
      f("sick_days", "sensitive", "days"),
      f("ni_number", "sensitive", "text"),
      f("home_address", "sensitive", "text"),
      f("birth_on", "sensitive", "date"),
    ],
    in: [
      f("person_ref", "needed", "text"),
      f("result", "needed", "word"),
      f("reason", "needed", "word"),
      f("pay_slip_on", "ordinary", "date"),
    ],
  },
  pension: {
    out: [
      f("person_ref", "needed", "text"),
      f("name", "needed", "text"),
      f("start_on", "ordinary", "date"),
      f("pay_pence", "ordinary", "pence"),
      f("holiday_pay_pence", "ordinary", "pence"),
      f("bonus_pence", "ordinary", "pence"),
      f("birth_on", "sensitive", "date"),
    ],
    in: stateIn,
  },
  job_board: {
    out: jobOut,
    in: [...applicantIn, f("advert_state", "ordinary", "word"), f("advert_on", "ordinary", "date")],
  },
  applicant_system: { out: jobOut, in: [...applicantIn, f("stage", "ordinary", "word")] },
  health_scheme: {
    out: [
      f("person_ref", "needed", "text"),
      f("name", "needed", "text"),
      f("joined_on", "needed", "date"),
      f("left_on", "needed", "date"),
    ],
    in: stateIn,
  },
};

/** The words that may come in, field by field. */
export const WORDS_IN: Partial<Record<HrKind, Record<string, readonly string[]>>> = {
  payroll: {
    result: ["received", "refused"],
    reason: ["no_payroll_number", "unknown_person", "missing_detail", "not_accepted", "other"],
  },
  pension: { state: ["joined", "left", "opted_out"] },
  health_scheme: { state: ["accepted", "ended"] },
  job_board: { advert_state: ["live", "ended"] },
  applicant_system: { stage: ["new", "shortlist", "interview"] },
};

export type Scalar = string | number | null;

/**
 * Keeps the allowed fields of the layout and drops everything else: a field that isn't in the
 * layout, isn't allowed or isn't one plain value never gets through, whoever asks. The database
 * does the same first; this is the second lock.
 */
export function pickAllowed(
  kind: HrKind,
  dir: Direction,
  row: Record<string, unknown>,
  allowed: readonly string[],
): Record<string, Scalar> {
  const out: Record<string, Scalar> = {};
  for (const field of HR_SHAPE[kind][dir]) {
    if (!allowed.includes(field.key) || !Object.hasOwn(row, field.key)) continue;
    const v = row[field.key];
    out[field.key] = typeof v === "string" || typeof v === "number" ? v : null;
  }
  return out;
}
