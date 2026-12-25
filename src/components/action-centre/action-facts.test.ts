import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import type { ActionItem } from "@/core/action-centre";
import messages from "@/messages/en-GB.json";
import { actionWhat, actionWhen } from "./action-facts";

const t = createTranslator({
  locale: "en-GB",
  messages,
  namespace: "actionCentre",
}) as unknown as Parameters<typeof actionWhat>[1];
const item = (kind: string, detail = "", due_at: string | null = "2026-12-24T22:00:00Z") =>
  ({ kind, detail, due_at }) as ActionItem;

describe("Action Centre lines say what each number and date is", () => {
  it("every kind's date has a word, or is left out", () => {
    for (const kind of Object.keys(messages.actionCentre.kinds)) {
      const when = actionWhen(item(kind), t);
      if (when !== null) expect(when, kind).toMatch(/^[A-Z][a-z -]+ \d{2}\/\d{2}\/\d{4}/);
    }
  });

  it("names counts, codes and dates", () => {
    expect(actionWhat(item("prep_open", "1"), t)).toBe("1 item still open");
    expect(actionWhen(item("prep_open"), t)).toBe("Due 24/12/2026, 22:00");
    expect(actionWhat(item("refusal_review", "no_id"), t)).toBe("No ID");
    expect(actionWhat(item("leave_pending", "25/12/2026"), t)).toBe("Leave on 25/12/2026");
    expect(actionWhen(item("leave_pending"), t)).toBe("Requested 24/12/2026, 22:00");
    expect(actionWhat(item("task_overdue"), t)).toBeNull();
  });

  it("leaves the time out where only a day was chosen", () => {
    expect(actionWhen(item("audit_due", "", "2026-12-24T00:00:00Z"), t)).toBe("Due 24/12/2026");
  });

  it("gives the last day a cleaning task could be done, not the midnight after it", () => {
    expect(actionWhen(item("cleaning_missed", "", "2026-12-25T00:00:00Z"), t)).toBe(
      "Due 24/12/2026",
    );
  });

  it("tells a repair's day from the time it was reported, in summer too", () => {
    expect(actionWhen(item("maintenance_urgent", "", "2026-07-01T23:00:00Z"), t)).toBe(
      "Due 02/07/2026",
    );
    expect(actionWhen(item("maintenance_urgent", "", "2026-07-01T09:12:00Z"), t)).toBe(
      "Reported 01/07/2026, 10:12",
    );
  });
});
