/** What the database answers about goals, one-to-ones, figures and development (hr_growing and beside it). */
export const GOAL_STATES = ["not_started", "on_the_way", "needs_help", "done", "stopped"] as const;
export type GoalState = (typeof GOAL_STATES)[number];
export type GoalLevel = "person" | "team" | "business";
export const TALK_KINDS = ["one_to_one", "review"] as const;
export type TalkKind = (typeof TALK_KINDS)[number];
export const FIGURES = [
  "checks_on_time",
  "procedures_read",
  "certificates_in_date",
  "issues_on_time",
  "bookings_served",
  "rooms_finished",
] as const;
export type Figure = (typeof FIGURES)[number];
export type SkillLevel = "learning" | "competent" | "trainer";

type Said = { from_person: boolean; by_name: string; at: string };
export type GoalUpdate = Said & {
  state: GoalState | null;
  due_on: string | null;
  body: string | null;
};
export type Goal = {
  id: string;
  level: GoalLevel;
  title: string;
  due_on: string | null;
  state: GoalState;
  plan_id: string | null;
  helps: string | null;
  can_change: boolean;
  /** Written by the reader within the last day: can be taken back. */
  mine?: boolean;
  from_person?: boolean;
  by_name?: string;
  at?: string;
  updates?: GoalUpdate[];
  team?: string;
};
export type Note = Said & { id: number; body: string; mine: boolean };
export type Meeting = {
  id: string;
  kind: TalkKind | "improvement";
  planned_at: string | null;
  held_on: string | null;
  help: string | null;
  ends_on: string | null;
  cancelled: boolean;
  /** Begun while the business shares one-to-ones with the other managers of the person. */
  shared: boolean;
  by_name: string;
  at: string;
  mine: boolean;
  notes: Note[];
};
export type Step = {
  id: string;
  title: string;
  by_on: string | null;
  state: "planned" | "done" | "stopped";
  from_person: boolean;
  by_name: string;
  agreed_name: string | null;
  skill: string | null;
};
export type Development = {
  wants: string | null;
  wants_id: string | null;
  skills: { skill: string; now: SkillLevel | null; aim: SkillLevel }[];
  steps: Step[];
  positions: { id: string; name: string; next: boolean }[];
};
export type KeyFigures = {
  position: string;
  from: string;
  to: string;
  /** `of` null: nothing recorded. `now`: as it stands today, not over the days. */
  items: { key: Figure; done: number | null; of: number | null; now: boolean }[];
};
export type Growing = {
  side: "self" | "manager" | "hr";
  left: boolean;
  name: string;
  starts_on: string | null;
  ends_on: string | null;
  position: string | null;
  place: string | null;
  one_to_one_every_weeks: number | null;
  share_one_to_ones: boolean;
  /** For a manager: somebody else has a talk with this person, which stays between those two. */
  others_talked: boolean;
  keep_months: number;
  six_months_on: string | null;
  goals: Goal[];
  meetings: Meeting[];
  feedback: Note[];
  figures: KeyFigures | null;
  development: Development | null;
};

export type TeamGoal = Goal & { location_id: string | null; department_id: string | null };
export type GrowingList = {
  reviews: boolean;
  hr: boolean;
  can_business: boolean;
  people: {
    membership_id: string;
    name: string;
    position: string | null;
    goals: number;
    needs_help: number;
    last_on: string | null;
    next_at: string | null;
  }[];
  left: { membership_id: string; name: string; ends_on: string | null }[];
  goals: TeamGoal[];
  teams: { location_id: string; department_id: string | null; name: string }[];
};
export type Paths = {
  can_edit: boolean;
  skills: { id: string; name: string }[];
  positions: {
    id: string;
    name: string;
    skills: { id: string; name: string; level: SkillLevel }[];
    next: { id: string; name: string }[];
  }[];
};
export type Successors = {
  rows: {
    id: string;
    position_id: string | null;
    position: string;
    location: string;
    membership_id: string;
    name: string;
    note: string | null;
    by_name: string;
    at: string;
  }[];
  people: { id: string; name: string }[];
  positions: { id: string; name: string }[];
  locations: { id: string; name: string }[];
};
