/** What the HR connections page reads. Pure: types and small rules, no server code. */
import type { Direction, FieldClass, HrKind } from "@/core/integrations/hr/shape";

export const HR_PARTNERS_PATH = "/settings/integrations/hr";
export const VIEWS = ["connections", "files", "sent", "layout"] as const;
export type View = (typeof VIEWS)[number];

type Needs = "hr.view" | "pay.manage" | "hr.hire";
/** One field, with who last allowed or stopped it. `by` is empty when that person has left. */
export type Choice = {
  dir: Direction;
  key: string;
  on: boolean;
  by: string | null;
  at: string | null;
};
export type ShapeField = {
  kind: HrKind;
  dir: Direction;
  key: string;
  class: FieldClass;
  needs: Needs;
};
export type HrConnection = {
  id: string;
  kind: HrKind;
  provider: string;
  practice: boolean;
  enabled: boolean;
  status: "disabled" | "configured" | "active" | "error";
  location_id: string | null;
  location: string | null;
  ready: boolean;
  choices: Choice[];
};
export type HrPartners = {
  /** Looks after every property, so may choose for the whole business. */
  whole: boolean;
  can: Record<Needs, boolean>;
  hiring_on: boolean;
  platform_on: boolean;
  practice_on: boolean;
  fields: ShapeField[];
  providers: { key: string; kind: HrKind; practice: boolean; enabled: boolean }[];
  files: Record<HrKind, { ready: boolean; ready_in: boolean; choices: Choice[] }>;
  connections: HrConnection[];
};
export type Sources = {
  pay_runs: {
    id: string;
    from: string;
    to: string;
    location_id: string | null;
    location: string | null;
    people: number;
  }[];
  benefits: { id: string; kind: "health" | "pension"; name: string }[];
  vacancies: { id: string; name: string; location_id: string; location: string }[];
};
export type Batch = {
  id: string;
  kind: HrKind;
  practice: boolean;
  provider: string | null;
  connected: boolean;
  /** Made by hand, given by a person. */
  file: boolean;
  from: string | null;
  to: string | null;
  at: string;
  by: string;
  stopped_at: string | null;
  people: number;
  received: number;
  refused: number;
  open: number;
  cancelled: number;
  tries: { at: string; status: string; code: string | null }[];
  refusals: { membership_id: string | null; code: string; name: string | null }[];
};
export type Waiting = {
  id: string;
  kind: HrKind;
  what: "pay_slip" | "pension" | "health" | "applicant" | "advert";
  practice: boolean;
  file: boolean;
  word: string | null;
  on: string | null;
  at: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  job: string | null;
  now: { state: string; on: string } | null;
};

/** Which permission a kind of company belongs to: the same rule as hr_partner_start(). */
export function mayUse(d: Pick<HrPartners, "can" | "hiring_on">, kind: HrKind): boolean {
  if (kind === "payroll" || kind === "pension") return d.can["pay.manage"];
  if (kind === "health_scheme") return d.can["hr.view"];
  return d.can["hr.hire"] && d.hiring_on;
}

/** Fields that are known but not sent anywhere: what "Not sent" counts, for one set of choices. */
export const notSent = (choices: readonly Choice[]) =>
  choices.filter((c) => c.dir === "out" && !c.on).length;

export type BatchWord =
  "stopped" | "waiting" | "noAnswer" | "refused" | "cancelled" | "received" | "made" | "notSent";
/** One word for how a batch went. Never "received" while somebody is refused or without an answer. */
export function batchWord(b: Batch): BatchWord {
  const last = b.tries.at(-1);
  if (b.refused > 0) return "refused";
  if (b.stopped_at && b.received < b.people) return "stopped";
  if (b.open > 0) {
    if (b.file) return "made";
    if (last?.status === "queued" || last?.status === "running") return "waiting";
    return last?.code === "config" || last?.code === "auth" ? "notSent" : "noAnswer";
  }
  return b.received === 0 && b.cancelled > 0 ? "cancelled" : "received";
}
