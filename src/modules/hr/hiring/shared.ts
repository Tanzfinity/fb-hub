import { formatPence } from "@/core/money";
import { addDays } from "@/core/time";

/** Hiring: what the pages and actions share. Pure. Mirrors the hr_* functions of 20270117050100 to 0500. */
export const STAGES = [
  "new",
  "shortlist",
  "interview",
  "offer",
  "hired",
  "not_this_time",
  "withdrew",
] as const;
export type Stage = (typeof STAGES)[number];
/** The columns of the board, in order. The other two are lists under it. */
export const COLUMNS = ["new", "shortlist", "interview", "offer", "hired"] as const;
/** Where a person can be moved in one step. An offer, a hire and "Not this time" need more than that. */
export const MOVES = ["new", "shortlist", "interview"] as const;

export const SOURCES = [
  "job_page",
  "job_board",
  "told_by_staff",
  "college",
  "agency",
  "walked_in",
  "other",
] as const;
export type Source = (typeof SOURCES)[number];

export const VACANCY_STATES = ["asked", "sent_back", "open", "filled", "closed"] as const;
export type Pay = {
  pay_from_pence: number | null;
  pay_to_pence: number | null;
  pay_per: "hour" | "year" | null;
};
export type Vacancy = Pay & {
  id: string;
  version: number;
  job: string;
  position_id: string;
  location_id: string;
  location: string;
  department_id: string | null;
  department: string | null;
  places: number;
  hired: number;
  hours: string;
  show_pay: boolean;
  about: string;
  why: "new" | "replaces";
  replaces_id: string | null;
  replaces: string | null;
  note: string;
  score_questions: string[];
  on_page: boolean;
  state: (typeof VACANCY_STATES)[number];
  opened_on: string | null;
  ended_on: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  asked_by: string | null;
  mine: boolean;
  can_edit: boolean;
  can_decide: boolean;
  applied_myself: boolean;
  /** Offers above the approved pay that wait, for whoever may approve pay here. Missing until the migration is live. */
  offers?: WaitingOffer[];
};
type Money = { pay_pence: number; pay_per: "hour" | "year" };
/** The pay that somebody approved for the vacancy; null when nobody did. */
export type ApprovedPay = { from: number; to: number | null; per: "hour" | "year" } | null;
export type WaitingOffer = Money & {
  id: string;
  version: number;
  starts_on: string;
  asked_by: string | null;
  approved: ApprovedPay;
  /** Hours a week, only when an hour is compared with a year and the vacancy gives one clear number. */
  hours: number | null;
  can_decide: boolean;
};
export type Named = { id: string; name: string };
export type HiringPlace = Named & { whole: boolean; departments: Named[] };
export type Vacancies =
  | { on: false }
  | {
      on: true;
      approval: boolean;
      can_hire: boolean;
      vacancies: Vacancy[];
      jobs: Named[];
      locations: HiringPlace[];
    };

/** Null: nothing to approve. */
export type OfferState = "waiting" | "refused" | "approved" | null;

type NextInterview = { on: string; at: string; place: string };
export type BoardApplicant = {
  id: string;
  version: number;
  vacancy_id: string;
  name: string;
  stage: Stage;
  source: Source;
  source_name: string | null;
  applied_on: string;
  offer_on: string | null;
  offer_state?: OfferState;
  starts_on: string | null;
  decided_on: string | null;
  joined_on: string | null;
  interview: NextInterview | null;
  interviewers: string[] | null;
};
export type Board =
  { on: false } | { on: true; today: string; months: number; applicants: BoardApplicant[] };

export type Sheet = {
  membership_id: string;
  name: string;
  given: boolean;
  answers?: { q: string; score: number | null; note: string }[];
  note?: string;
};
export type Interview = {
  id: string;
  version: number;
  on_date: string;
  at_time: string;
  place: string;
  cancelled: boolean;
  mine: boolean;
  given: boolean;
  /** Whether the reader may see the other sheets. */
  open: boolean;
  people: Sheet[];
};
export type Answers = { q: string; a: string }[];
export type Applicant = Omit<Pay, "pay_per"> & {
  pay_per: "hour" | "year";
  id: string;
  version: number;
  vacancy_id: string;
  job: string;
  location: string;
  department: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  stage: Stage;
  reason: string | null;
  source: Source;
  source_name: string | null;
  applied_on: string;
  decided_on: string | null;
  keep_until: string | null;
  delete_on: string;
  hold: string | null;
  can_hr: boolean;
  today: string;
  questions: string[];
  offer:
    | (Money & {
        on: string;
        starts_on: string;
        state?: OfferState;
        hours?: number | null;
        /** Names of the people who can approve it, while it waits. */
        who?: string | null;
      })
    | null;
  approved_pay?: ApprovedPay;
  joined_on: string | null;
  works_here: Named | null;
  maybe: Named[];
  applications: {
    id: string;
    sent_at: string;
    first: boolean;
    by_hand: boolean;
    name: string;
    email: string | null;
    phone: string | null;
    right_to_work: boolean | null;
    start_on: string | null;
    answers: Answers;
    withdrew_on: string | null;
    file: boolean;
  }[];
  interviews: Interview[];
  steps: {
    id: number;
    kind: string;
    stage: Stage;
    body: string | null;
    by: string | null;
    at: string;
  }[];
  people: Named[];
};
export type StarterSteps = {
  details: boolean;
  papers: number;
  checked: boolean;
  contract: string | null;
};
export type HireChoices = {
  can_invite: boolean;
  employer: string;
  invited_until: string | null;
  roles: (Named & { key: string })[];
  starter: StarterSteps | null;
};
export type Results =
  | { on: false }
  | {
      on: true;
      sources: { source: Source; applicants: number; hired: number }[];
      filled: { id: string; job: string; places: number; days: number; ended_on: string }[];
    };
export type JobPage = {
  part_on: boolean;
  version: number;
  can_edit: boolean;
  /** The business's own switch. */
  on: boolean;
  /** Visitors can open it: the switch, and Taventra's own for real businesses. */
  open: boolean;
  text: string | null;
  questions: string[] | null;
  slug: string | null;
  phone: string | null;
  privacy_url: string | null;
  daily_limit: number;
  months: number;
};

/** "£14.20 to £16.50", "£14.20" or null. The word for hour or year is in the messages. */
export function payRange({ pay_from_pence: from, pay_to_pence: to }: Pay): string | null {
  if (from === null) return null;
  const amount = (p: number) => formatPence(p);
  return to === null || to === from ? amount(from) : `${amount(from)} to ${amount(to)}`;
}

/** The most that was approved, in the unit of the offer: an hour × hours a week × 52 is a year. Null when not another unit. */
export function approvedAs(
  approved: ApprovedPay,
  hours: number | null | undefined,
  per: "hour" | "year",
) {
  if (!approved || approved.per === per || !hours) return null;
  const top = approved.to ?? approved.from;
  return Math.floor(per === "year" ? top * hours * 52 : top / hours / 52);
}

/** "14.20", "£14", "30,000" → pence; null for empty, undefined for something else. */
export function readPounds(text: string): number | null | undefined {
  const clean = text.replace(/[£,\s]/g, "");
  if (!clean) return null;
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(clean)) return undefined;
  const pence = Math.round(Number(clean) * 100);
  return pence > 0 ? pence : undefined;
}

/** The four figures over the pages: facts to act on, never a score. */
export function figures(
  vacancies: readonly Vacancy[],
  applicants: readonly BoardApplicant[],
  today: string,
) {
  const open = vacancies.filter((v) => v.state === "open");
  const ids = new Set(open.map((v) => v.id));
  const week = applicants.filter(
    (a) =>
      a.stage === "interview" &&
      a.interview &&
      a.interview.on >= today &&
      a.interview.on <= addDays(today, 6),
  );
  const offers = applicants.filter((a) => a.stage === "offer");
  return {
    open: open.length,
    waiting: vacancies.filter((v) => v.state === "asked").length,
    applicants: applicants.filter((a) => ids.has(a.vacancy_id)).length,
    interviews: week.length,
    interviewDays: [...new Set(week.map((a) => a.interview!.on))].sort(),
    offers: offers.length,
    offerDays: [...new Set(offers.flatMap((a) => (a.offer_on ? [a.offer_on] : [])))].sort(),
  };
}

/**
 * Words that point at something an employer may not ask about before a job offer: health and
 * disability, age, religion, family, where somebody comes from, orientation, union (GOV.UK,
 * "Employers: preventing discrimination", read 29/12/2026). A nudge to think, not a filter: the
 * plain line beside the questions is always there, and some questions are allowed for some jobs.
 */
const PROTECTED =
  /\b(age|how old|old are you|date of birth|birthday|born|birthplace|health(y)?|ill(ness)?|sick(ness)?|disab\w*|medical|medication|condition|doctor|pregnan\w*|maternity|child(ren)?|kids?|baby|family|famil\w+|married|marriage|partner|husband|wife|single|divorc\w*|civil partner\w*|religio\w*|faith|church|mosque|pray\w*|sabbath|belief|race|ethnic\w*|nationality|native|mother tongue|come from|accent|gender|sex(ual\w*)?|gay|lesbian|transgender|orientation|trade union|union member\w*)\b/i;
export const touchesProtected = (question: string) => PROTECTED.test(question);

/** Ready-made questions: about the work only. Their words are in the messages (hr.hiring.page.ready). */
export const READY_QUESTIONS = ["similar", "interest", "certificates", "notice"] as const;

/** Under five people a share says too much about each of them: numbers only. */
export const canShare = (n: number) => n >= 5;
