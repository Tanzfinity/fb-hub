import type { Badge } from "@/components/ui/feedback";
import type { GoalState, Growing, Meeting } from "./types";

type Tone = NonNullable<React.ComponentProps<typeof Badge>["tone"]>;
export const STATE_TONE: Record<GoalState, Tone> = {
  not_started: "neutral",
  on_the_way: "success",
  needs_help: "warning",
  done: "success",
  stopped: "neutral",
};

const OPEN = (s: GoalState) => s !== "done" && s !== "stopped";

/** The person's own goals that are still open. Those of an improvement plan stay with the plan. */
export function ownGoals(g: Pick<Growing, "goals">) {
  const own = g.goals.filter((x) => x.level === "person" && !x.plan_id);
  const open = own.filter((x) => OPEN(x.state));
  return {
    open,
    shared: g.goals.filter((x) => x.level !== "person"),
    closed: own.filter((x) => !OPEN(x.state)),
    needHelp: open.filter((x) => x.state === "needs_help").length,
  };
}

/** Planned talks, soonest first; those that took place, newest first; improvement plans apart. */
export function sortTalks(meetings: Meeting[]) {
  const talks = meetings.filter((m) => m.kind !== "improvement");
  const planned = talks
    .filter((m) => !m.held_on && !m.cancelled)
    .sort((a, b) => (a.planned_at ?? "").localeCompare(b.planned_at ?? ""));
  return {
    planned,
    next: planned[0] ?? null,
    // A cancelled talk stays only when somebody wrote something for it.
    held: talks.filter((m) => m.held_on || (m.cancelled && m.notes.length > 0)),
    plans: meetings.filter((m) => m.kind === "improvement"),
  };
}

/** Skill choices of one position from its form: `skill_<id>` holds a level, or nothing. */
export function positionFromForm(fd: FormData) {
  const skills: Record<string, string> = {};
  for (const [k, v] of fd.entries())
    if (k.startsWith("skill_") && typeof v === "string" && v) skills[k.slice(6)] = v;
  return { skills, next: fd.getAll("next").map(String) };
}

/** Key figures from HR settings: `figures_<position id>`, one box for each. */
export function figuresFromForm(fd: FormData) {
  const out: Record<string, string[]> = {};
  for (const [k, v] of fd.entries())
    if (k.startsWith("figures_") && typeof v === "string") (out[k.slice(8)] ??= []).push(v);
  return out;
}
