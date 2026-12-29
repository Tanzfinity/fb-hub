/** Accident records: words and shapes. The database checks and works out everything else. Pure. */
export const INJURY_KINDS = [
  "fracture",
  "amputation",
  "sight",
  "crush",
  "burn",
  "scalping",
  "unconscious",
  "enclosed_space",
  "death",
] as const;
export const DAYS_OFF = ["not_known", "none", "to_3", "over_3", "over_7"] as const;
export const REPORT_CHOICES = ["open", "reported", "not_reportable", "advice"] as const;
export const REPORTED_HOW = ["online", "phone", "other"] as const;
export type InjuryKind = (typeof INJURY_KINDS)[number];
export type DaysOff = (typeof DAYS_OFF)[number];
export type ReportChoice = (typeof REPORT_CHOICES)[number];
export type Prompt = "death" | "specified" | "visitor_hospital" | "over_7" | "over_3";

/** HSE, "Report a RIDDOR incident", read 29/12/2026 [V]. */
export const HSE_REPORT_URL = "https://www.hse.gov.uk/riddor/reporting/index.htm";

export type AccidentRow = {
  id: string;
  person_name: string;
  happened_on: string;
  location: string | null;
  at_work: boolean;
  days_off: DaysOff;
  report_choice: ReportChoice;
  prompts: Prompt[];
  report_by: string | null;
};
export type Accident = AccidentRow & {
  version?: number;
  incident_id?: string | null;
  happened_at: string;
  place: string;
  what_happened: string;
  person_job: string;
  person_here: boolean;
  injury: string;
  injury_kinds: InjuryKind[];
  to_hospital: boolean;
  first_aid: string | null;
  back_on: string | null;
  choice_reason?: string | null;
  reported_on: string | null;
  reported_how: (typeof REPORTED_HOW)[number] | null;
  reference: string | null;
  entered_on: string;
  entered_by_name?: string;
  can_edit: boolean;
  changes?: { version: number; by: string; at: string; before: Record<string, unknown> }[];
};

/** Something to report or decide is still open: over 3 days off is only recorded. */
export const undecided = (a: Pick<AccidentRow, "prompts" | "report_choice">) =>
  a.prompts.some((p) => p !== "over_3") &&
  (a.report_choice === "open" || a.report_choice === "advice");
