import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import type { ActionItem } from "@/core/action-centre";
import messages from "@/messages/en-GB.json";
import { workLine } from "./work-line";

const ACTION_KINDS = Object.keys(messages.actionCentre.kinds);
const say = (namespace: string) =>
  createTranslator({ locale: "en-GB", messages, namespace: namespace as never }) as never;
const words = { t: say("work"), ta: say("actionCentre"), tc: say("common") };
const now = Date.parse("2026-12-23T18:00:00Z");
const line = (over: Partial<ActionItem>, leaveType?: string | null) =>
  workLine(
    {
      kind: "task_overdue",
      severity: 2,
      title: "Clean the hood",
      detail: "Kitchen",
      due_at: null,
      link: "/tasks/1",
      ref_id: "1",
      location_id: null,
      owner_name: null,
      snoozed_until: null,
      escalated: false,
      ...over,
    } as ActionItem,
    now,
    words,
    leaveType,
  );

describe("one line of work, as in the owner's picture", () => {
  it("says how late it is, in red", () => {
    expect(line({ due_at: "2026-12-22T22:00:00Z", severity: 1 })).toEqual({
      title: "Clean the hood",
      sub: "Kitchen",
      word: "20 h late",
      alert: true,
    });
  });

  it("names a leave request and counts its days, both ends included", () => {
    const one = line({ kind: "leave_pending", title: "Imogen Robinson", detail: "29/12/2026" });
    expect(one).toMatchObject({
      title: "Leave: Imogen Robinson",
      sub: "29/12/2026",
      word: "1 day",
    });
    const three = line({
      kind: "leave_pending",
      title: "Ruby Bennett",
      detail: "12/01/2027 – 14/01/2027",
    });
    expect(three).toMatchObject({ sub: "12/01/2027 to 14/01/2027", word: "3 days", alert: false });
  });

  it("calls a new procedure New", () => {
    expect(
      line({ kind: "sop_review", title: "Accepting deliveries", detail: "First version" }),
    ).toMatchObject({
      title: "Procedure: Accepting deliveries",
      sub: "First version",
      word: "New",
    });
  });

  it("says expired in red, and how many days are left before that", () => {
    const cert = { kind: "certificate_expiring", title: "Fire Marshal", detail: "Ruby Bennett" };
    expect(line({ ...cert, due_at: "2027-01-04T00:00:00Z" })).toMatchObject({
      word: "12 days left",
      alert: false,
    });
    expect(line({ ...cert, due_at: "2026-12-23T00:00:00Z" })).toMatchObject({ word: "Today" });
    expect(line({ ...cert, due_at: "2026-12-20T00:00:00Z" })).toMatchObject({
      word: "Expired",
      alert: true,
    });
    expect(line({ kind: "qualification_expired", severity: 1 })).toMatchObject({ word: "Expired" });
  });

  it("adds the type of leave to the dates, as it reads in a sentence", () => {
    const leave = { kind: "leave_pending", detail: "29/12/2026" };
    const sub = (type: string | null) => line(leave, type).sub;
    expect(sub("Time off in lieu")).toBe("29/12/2026, time off in lieu");
    expect(sub("TOIL")).toBe("29/12/2026, TOIL");
    expect(sub(null)).toBe("29/12/2026");
  });

  it("says since when an urgent thing has been open", () => {
    const temp = { kind: "incident_open", severity: 1 };
    expect(line({ ...temp, due_at: "2026-12-23T14:10:00Z" })).toMatchObject({
      word: "Since 14:10",
      alert: true,
    });
    expect(line({ ...temp, due_at: "2026-12-21T14:10:00Z" }).word).toBe("Since 21/12");
    expect(line(temp).word).toBe("Urgent");
  });

  it("never shows a bare number or a code as the second line", () => {
    expect(line({ kind: "prep_open", title: "Kitchen", detail: "1" }).sub).not.toBe("1");
    expect(line({ kind: "refusal_review", detail: "no_id" }).sub).not.toContain("_");
  });

  it("has a title, a line and a word for every kind there is", () => {
    for (const kind of ACTION_KINDS) {
      const l = line({ kind, detail: "", due_at: "2026-12-24T12:00:00Z" });
      for (const text of [l.title, l.sub, l.word]) {
        expect(text, kind).toBeTruthy();
        expect(text, kind).not.toMatch(/^(work|actionCentre|common)\./);
      }
    }
  });
});
