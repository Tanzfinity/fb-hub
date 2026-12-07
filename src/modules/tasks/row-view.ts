import { lateBy, type Late } from "@/core/late-by";

/** How a task row looks: finished tasks go quiet, overdue and urgent ones go red, with words. */
export function taskRowView(
  task: { status: string; priority: string; due_at: string | null },
  now: number,
): {
  done: boolean;
  overdue: boolean;
  late: Late | null;
  tone: "danger" | "warning" | "accent" | "neutral";
  pill: "critical" | "warning" | "info" | "neutral";
} {
  const done = task.status !== "open";
  const late = done ? null : lateBy(task.due_at, now);
  const overdue = late !== null;
  const pill =
    task.priority === "urgent"
      ? "critical"
      : task.priority === "high"
        ? "warning"
        : task.priority === "normal"
          ? "info"
          : "neutral";
  const tone = done
    ? "neutral"
    : overdue || task.priority === "urgent"
      ? "danger"
      : task.priority === "high"
        ? "warning"
        : "accent";
  return { done, overdue, late, tone, pill };
}
