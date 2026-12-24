import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MyWorkLink } from "./my-work-link";
import type { ActionItemSummary, NeedsState } from "./needs-store";
import { workCountOf } from "./work-count";

let state: NeedsState = { status: "idle" };
vi.mock("./needs-provider", () => ({ useNeedsState: () => state }));
afterEach(() => void (state = { status: "idle" }));

const NOW = Date.parse("2026-12-24T12:00:00Z");
const items = (n: number, snoozed_until: string | null = null): ActionItemSummary[] =>
  Array.from({ length: n }, (_, i) => ({
    kind: "task_overdue",
    ref_id: String(i),
    title: "Order linen",
    detail: "",
    link: "/app/x/tasks/1",
    severity: 2,
    escalated: false,
    due_at: null,
    snoozed_until,
    location_id: null,
    owner_name: null,
  }));
const ready = (list: ActionItemSummary[]): NeedsState => ({
  status: "ready",
  at: NOW,
  readAt: NOW,
  items: list,
  counts: {},
  late: [],
});
const link = (s: NeedsState) => {
  state = s;
  return renderToStaticMarkup(
    <MyWorkLink
      href="/app/x/inbox"
      label="My work"
      countLabels={{ one: "My work, 1 thing needs you", many: "My work, {count} things need you" }}
      notChecked="My work, could not check what needs you"
    />,
  );
};

describe("the red number", () => {
  it("shows nothing while loading", () => {
    for (const s of [{ status: "idle" }, { status: "pending" }] as NeedsState[]) {
      expect(workCountOf(s)).toBeUndefined();
      expect(link(s)).not.toMatch(/aria-label|<span/);
    }
    expect(link(ready([]))).not.toMatch(/aria-label|<span/);
  });

  it("after a failure it says it could not check, so it never looks like nothing to do", () => {
    const html = link({ status: "failed", at: NOW });
    expect(workCountOf({ status: "failed", at: NOW })).toBeUndefined();
    expect(html).toContain('aria-label="My work, could not check what needs you"');
    expect(html).toMatch(/<span[^>]*>\?<\/span>/);
  });

  it("says it in words to a screen reader, and shows 99+ above 99", () => {
    expect(link(ready(items(12)))).toMatch(/aria-label="My work, 12 things need you".*>12</);
    expect(link(ready(items(1)))).toContain('aria-label="My work, 1 thing needs you"');
    const many = link(ready(items(120)));
    expect(many).toContain('aria-label="My work, 120 things need you"');
    expect(many).toContain(">99+<");
  });

  it("does not count items snoozed until later", () => {
    const list = [...items(3), ...items(2, "2026-12-25T00:00:00Z")];
    expect(workCountOf(ready(list))).toBe(3);
  });
});
