/** Surveys, thank-yous, activities and questions to HR: shapes and the small rules of the forms. Pure. */
export const PARTS = ["thanks", "activities", "well_being", "ask_hr"] as const;
export type Part = (typeof PARTS)[number];
export type Parts = Record<Part, boolean>;

/** No, A little, Mostly, Yes: 1 to 4 in the database, where 0 is "left empty". */
export const CHOICES = ["no", "little", "mostly", "yes"] as const;
export const MOST_QUESTIONS = 5;

export type SurveyQuestion = { text: string; kind: "choice" | "words" };
export type Survey = {
  id: string;
  title: string;
  ends_on: string;
  least: number;
  state: "open" | "done" | "ended";
  questions: SurveyQuestion[];
};
export type Mine = Parts & { surveys: { id: string; title: string; ends_on: string }[] };

export type Place = {
  location_id: string | null;
  department_id: string | null;
  /** Empty: the whole business. */
  name: string | null;
  people: number;
};
export type SurveyRow = {
  id: string;
  title: string;
  place: string | null;
  sent_on: string;
  ends_on: string;
  asked: number;
  answered: number;
  finished: boolean;
  enough: boolean;
};
export type SurveyList = {
  on: boolean;
  written: boolean;
  least: number;
  surveys: SurveyRow[];
  places: Place[];
};
export type Results = Omit<SurveyRow, "finished"> & {
  least: number;
  trimmed: boolean;
  questions?: (SurveyQuestion & { counts?: number[]; words?: string[] })[];
  /** Without a name: teams too small to show alone. */
  groups?: { name: string | null; answered: number; counts: number[][] }[];
};

export type Thanks = {
  team_sees: boolean;
  mine: { id: string; from: string; words: string; on: string; team: boolean; hidden: boolean }[];
  team: { from: string; to: string; words: string; on: string }[];
  people: { id: string; name: string }[];
};
export type Activity = {
  id: string;
  title: string;
  on: string;
  at: string | null;
  place: string | null;
  details: string | null;
  property: string | null;
  cancelled: boolean;
  count: number;
  in: boolean;
  names: string[];
  can_cancel: boolean;
};
export type Note = { from_person: boolean; by: string; words: string; at: string };
export type Question = { id: string; answered: boolean; last_at: string; notes: Note[] };
export type MyQuestions = {
  on: boolean;
  speak_up: boolean;
  readers: string[];
  questions: Question[];
};
export type HelpLine = { name: string; phone: string; web: string };

/** One value for a place in a list: "" is the whole business, "<property>" or "<property>:<department>". */
export const placeValue = (p: Pick<Place, "location_id" | "department_id">) =>
  [p.location_id, p.department_id].filter(Boolean).join(":");

/** Whole per cents of the people who answered a question; what was left empty is not part of it. */
export function shares(counts: number[]): { share: number; n: number }[] {
  const given = counts.slice(1);
  const all = given.reduce((a, b) => a + b, 0);
  return given.map((n) => ({ n, share: all ? Math.round((n / all) * 100) : 0 }));
}

/** The help lines of the set-up form, one row each; empty rows are left out. */
export const helpLinesFromForm = (names: string[], phones: string[], webs: string[]): HelpLine[] =>
  names
    .map((name, i) => ({ name, phone: phones[i] ?? "", web: webs[i] ?? "" }))
    .map((l) => ({ name: l.name.trim(), phone: l.phone.trim(), web: l.web.trim() }))
    .filter((l) => l.name || l.phone || l.web);
