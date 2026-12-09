import { addDays } from "@/core/time";
import { coverage, type Requirement } from "./planning";
import { londonParts, workedHours, workingTimeWarnings, type WtShift } from "./working-time";
import { withYoungWorkers, YOUNG_RULES, type YoungBand } from "./young-workers";

/**
 * The checks run before rota changes are saved or published. Each rule has a
 * level set by the organisation (rota_settings.validation_rules):
 *   block    — the change cannot be saved;
 *   override — it can be saved by someone with rota.override, who gives a reason (recorded);
 *   warn     — shown, nothing else;
 *   off      — not checked.
 * Only problems the reviewed changes cause or touch are reported, so an old
 * warning elsewhere on the rota never stops an unrelated change.
 * These are planning aids, not legal advice.
 */
export const RULES = [
  "on_leave",
  "unavailable",
  "day_off",
  "rest_between",
  "break",
  "weekly_rest",
  "over_48_week",
  "average_48",
  "skills",
  "understaffed",
  "over_contract",
  "blackout",
  ...YOUNG_RULES,
] as const;
export type Rule = (typeof RULES)[number];
export const LEVELS = ["block", "override", "warn", "off"] as const;
export type Level = (typeof LEVELS)[number];
export type Rules = Record<Rule, Level>;

export const DEFAULT_RULES: Rules = {
  on_leave: "override",
  unavailable: "warn",
  day_off: "warn",
  // Owner 09/12/2026: a short rest between working days is flagged but does not stop the rota.
  rest_between: "warn",
  break: "warn",
  weekly_rest: "override",
  over_48_week: "warn",
  average_48: "override",
  skills: "warn",
  understaffed: "warn",
  over_contract: "warn",
  blackout: "override",
  young_daily_hours: "override",
  young_weekly_hours: "override",
  young_rest_between: "override",
  young_weekly_rest: "override",
  young_break: "override",
  young_night_core: "block",
  young_night_edge: "override",
  under_16: "override",
};

/** Saved rules with defaults for anything missing or unknown. */
export function readRules(value: unknown): Rules {
  const out = { ...DEFAULT_RULES };
  if (value && typeof value === "object") {
    for (const r of RULES) {
      const v = (value as Record<string, unknown>)[r];
      if (typeof v === "string" && (LEVELS as readonly string[]).includes(v)) out[r] = v as Level;
    }
  }
  return out;
}

export type CheckShift = {
  id: string;
  membershipId: string | null;
  departmentId: string | null;
  startsAt: string;
  endsAt: string;
  breakMinutes: number;
  roleLabel: string | null;
  isTraining: boolean;
  requiredSkillId: string | null;
};

export type Issue = {
  /** Stable key used to attach an override reason. */
  key: string;
  rule: Rule;
  level: Exclude<Level, "off">;
  membershipId: string | null;
  shiftId: string | null;
  date: string | null;
  value?: number;
  /** Extra words for the message (a requirement's period, a blackout's name). */
  detail?: string;
};

export function checkRota(input: {
  rules: Rules;
  weekStartIso: string;
  weekEndIso: string;
  days: string[];
  /** The week's shifts at this property after the changes. */
  shifts: CheckShift[];
  /** The people's other shifts (other properties, the 16 weeks before) for Working Time. */
  otherShifts: WtShift[];
  /** What the changes touch. */
  touchedShifts: ReadonlySet<string>;
  touchedPeople: ReadonlySet<string>;
  touchedDays: ReadonlySet<string>;
  leave: { membershipId: string; startsOn: string; endsOn: string }[];
  newLeave: { membershipId: string; startsOn: string; endsOn: string }[];
  unavailable: Parameters<typeof workingTimeWarnings>[0]["unavailable"];
  daysOff: ReadonlySet<string>;
  optedOut: ReadonlySet<string>;
  contracted: ReadonlyMap<string, number | null>;
  skills: ReadonlyMap<string, ReadonlySet<string>>;
  requirements: Requirement[];
  blackouts: { startsOn: string; endsOn: string; name: string }[];
  /** Who is under 16 / under 18 on which dates (no dates of birth). */
  youngBands?: YoungBand[];
}): Issue[] {
  const out: Issue[] = [];
  const add = (i: Omit<Issue, "key" | "level">) => {
    const level = input.rules[i.rule];
    if (level === "off") return;
    const key = [i.rule, i.membershipId ?? "", i.shiftId ?? "", i.date ?? "", i.detail ?? ""].join(
      "|",
    );
    if (!out.some((x) => x.key === key)) out.push({ ...i, level, key });
  };
  const assigned = input.shifts.filter((s) => s.membershipId);
  const bands = input.youngBands ?? [];
  const wtShifts: WtShift[] = [
    ...input.otherShifts.filter((s) => input.touchedPeople.has(s.membershipId)),
    ...assigned
      .filter((s) => input.touchedPeople.has(s.membershipId!))
      .map((s) => ({
        id: s.id,
        membershipId: s.membershipId!,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        breakMinutes: s.breakMinutes,
      })),
  ];
  const wt = workingTimeWarnings({
    weekStartIso: input.weekStartIso,
    weekEndIso: input.weekEndIso,
    shifts: wtShifts,
    optedOut: input.optedOut,
    leave: input.leave,
    unavailable: input.unavailable,
  });
  for (const w of withYoungWorkers({
    adult: wt,
    shifts: wtShifts,
    bands,
    weekStartIso: input.weekStartIso,
    weekEndIso: input.weekEndIso,
  })) {
    if (w.shiftId && !input.touchedShifts.has(w.shiftId)) continue;
    const s = w.shiftId ? input.shifts.find((x) => x.id === w.shiftId) : undefined;
    add({
      rule: w.kind,
      membershipId: w.membershipId,
      shiftId: w.shiftId ?? null,
      date: s ? londonParts(s.startsAt).date : null,
      value: w.value,
      detail: "detail" in w ? w.detail : undefined,
    });
  }

  for (const s of assigned) {
    if (!input.touchedShifts.has(s.id)) continue;
    const date = londonParts(s.startsAt).date;
    if (input.daysOff.has(`${s.membershipId}|${date}`))
      add({ rule: "day_off", membershipId: s.membershipId, shiftId: s.id, date });
    if (s.requiredSkillId && !input.skills.get(s.membershipId!)?.has(s.requiredSkillId))
      add({ rule: "skills", membershipId: s.membershipId, shiftId: s.id, date });
  }

  for (const person of input.touchedPeople) {
    const hours = assigned
      .filter((s) => s.membershipId === person)
      .reduce((n, s) => n + workedHours(s), 0);
    const limit = Number(input.contracted.get(person) ?? 0);
    if (limit > 0 && hours > limit + 0.01)
      add({
        rule: "over_contract",
        membershipId: person,
        shiftId: null,
        date: null,
        value: Math.round(hours * 10) / 10,
      });
  }

  const cover = coverage(
    input.days.filter((d) => input.touchedDays.has(d)),
    input.requirements,
    input.shifts
      .filter((s) => !s.isTraining)
      .map((s) => ({ ...s, membershipId: s.membershipId ?? "" })),
  );
  for (const c of cover)
    if (c.scheduled < c.requirement.headcount)
      add({
        rule: "understaffed",
        membershipId: null,
        shiftId: null,
        date: c.date,
        value: c.requirement.headcount - c.scheduled,
        detail: `${c.requirement.startTime.slice(0, 5)}–${c.requirement.endTime.slice(0, 5)}`,
      });

  for (const l of input.newLeave)
    for (const b of input.blackouts)
      if (l.startsOn <= b.endsOn && b.startsOn <= l.endsOn)
        add({
          rule: "blackout",
          membershipId: l.membershipId,
          shiftId: null,
          date: l.startsOn,
          detail: b.name,
        });

  return out;
}

/** Days from `from` to `to` inclusive. */
export function eachDay(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Whether a set of issues can be saved, and which need a recorded reason. */
export function gate(issues: Issue[], reasons: Record<string, string>, canOverride: boolean) {
  const blocked = issues.filter((i) => i.level === "block");
  const needReason = issues.filter((i) => i.level === "override");
  const missing = needReason.filter((i) => (reasons[i.key] ?? "").trim().length < 3);
  return {
    blocked,
    needReason,
    ok: blocked.length === 0 && (needReason.length === 0 || (canOverride && missing.length === 0)),
    missing,
  };
}
