import { describe, expect, it } from "vitest";
import {
  proceduresForPerson,
  requestSummary,
  todayShifts,
  toDoNow,
  type ChecklistDue,
} from "./summaries";

const TODAY = "2026-12-10";

describe("requestSummary", () => {
  it("counts open requests (pending or needing a reply) across leave and availability", () => {
    const s = requestSummary(
      [
        { status: "pending", starts_on: "2026-12-20", ends_on: "2026-12-21" },
        { status: "clarification_requested", starts_on: "2026-12-22", ends_on: "2026-12-22" },
        { status: "declined", starts_on: "2026-12-23", ends_on: "2026-12-23" },
      ],
      [{ status: "pending" }, { status: "approved" }],
      TODAY,
    );
    expect(s.waiting).toBe(3);
    expect(s.nextLeave).toBeNull();
  });

  it("finds the next approved time off; one already started counts from today", () => {
    expect(
      requestSummary(
        [
          { status: "approved", starts_on: "2026-12-24", ends_on: "2026-12-26" },
          { status: "approved", starts_on: "2026-12-08", ends_on: "2026-12-11" },
          { status: "approved", starts_on: "2026-12-01", ends_on: "2026-12-02" },
        ],
        [],
        TODAY,
      ),
    ).toEqual({ waiting: 0, nextLeave: TODAY });
  });

  it("never treats an unknown or withdrawn status as approved", () => {
    expect(
      requestSummary(
        [
          { status: "withdrawn", starts_on: "2026-12-24", ends_on: "2026-12-26" },
          { status: "something_new", starts_on: "2026-12-24", ends_on: "2026-12-26" },
          { status: null, starts_on: "2026-12-24", ends_on: "2026-12-26" },
        ],
        [],
        TODAY,
      ),
    ).toEqual({ waiting: 0, nextLeave: null });
  });
});

describe("proceduresForPerson", () => {
  const docs = [
    { id: "d1", title: "Opening", current_version_id: "v1", archived_at: null },
    { id: "d2", title: "Bar close", current_version_id: "v2", archived_at: null },
    { id: "d3", title: "Other site", current_version_id: "v3", archived_at: null },
    { id: "d4", title: "Draft only", current_version_id: "v4", archived_at: null },
    { id: "d5", title: "Archived", current_version_id: "v5", archived_at: "2026-12-01" },
  ];
  const versions = [
    { id: "v1", status: "published", target_role_ids: [], target_location_ids: [] },
    { id: "v2", status: "published", target_role_ids: ["role-bar"], target_location_ids: null },
    { id: "v3", status: "published", target_role_ids: null, target_location_ids: ["loc-b"] },
    { id: "v4", status: "draft", target_role_ids: [], target_location_ids: [] },
    { id: "v5", status: "published", target_role_ids: [], target_location_ids: [] },
  ];

  it("keeps live, published procedures aimed at the person's role and property", () => {
    const me = { roleId: "role-team", locationIds: ["loc-a"], allLocations: false };
    expect(proceduresForPerson(docs, versions, me).map((d) => d.id)).toEqual(["d1"]);
    const bar = { roleId: "role-bar", locationIds: ["loc-a", "loc-b"], allLocations: false };
    expect(proceduresForPerson(docs, versions, bar).map((d) => d.id)).toEqual(["d1", "d2", "d3"]);
  });
});

describe("todayShifts (phone Today, 18/12/2026)", () => {
  const now = "2026-12-10T10:00:00.000Z";
  const s = (id: string, starts_at: string, ends_at: string) => ({ id, starts_at, ends_at });

  it("today's shifts, including one that started yesterday and is still going", () => {
    const v = todayShifts(
      [
        s("late", "2026-12-10T17:00:00Z", "2026-12-10T23:00:00Z"),
        s("night", "2026-12-09T22:00:00Z", "2026-12-10T11:00:00Z"),
        s("tomorrow", "2026-12-11T09:00:00Z", "2026-12-11T17:00:00Z"),
      ],
      now,
      TODAY,
    );
    expect(v.today.map((x) => x.id)).toEqual(["night", "late"]);
    expect(v.next).toBeNull();
  });

  it("no shift today: the next one", () => {
    const v = todayShifts(
      [
        s("b", "2026-12-14T09:00:00Z", "2026-12-14T17:00:00Z"),
        s("a", "2026-12-12T09:00:00Z", "2026-12-12T17:00:00Z"),
      ],
      now,
      TODAY,
    );
    expect(v.today).toEqual([]);
    expect(v.next?.id).toBe("a");
  });

  it("a shift that ended today is not today's shift any more", () => {
    const v = todayShifts([s("done", "2026-12-10T05:00:00Z", "2026-12-10T09:00:00Z")], now, TODAY);
    expect(v.today).toEqual([]);
  });
});

describe("toDoNow (phone Today, 18/12/2026)", () => {
  const now = "2026-12-10T10:00:00.000Z";
  const check = (over: Partial<ChecklistDue>): ChecklistDue => ({
    template_id: "t",
    template_name: "Opening",
    location_id: "L1",
    due_time: "09:00:00",
    run_id: null,
    run_status: null,
    is_overdue: false,
    ...over,
  });

  it("merges unfinished checklists and open tasks, soonest due first, undated last", () => {
    const items = toDoNow(
      [
        check({ template_id: "c1", template_name: "Close", due_time: "22:00:00" }),
        check({ template_id: "c2", template_name: "Open", due_time: "09:00:00", is_overdue: true }),
        check({ template_id: "c3", run_status: "completed" }),
        check({ template_id: "c4", template_name: "Fridge", due_time: null }),
      ],
      [
        { id: "k1", title: "Restock bar", due_at: "2026-12-10T12:00:00Z" },
        { id: "k2", title: "Call supplier", due_at: null },
      ],
      { now, today: TODAY, locationId: "L1" },
    );
    expect(items.map((i) => i.title)).toEqual([
      "Open",
      "Restock bar",
      "Close",
      "Fridge",
      "Call supplier",
    ]);
    expect(items[0]).toMatchObject({ kind: "checklist", overdue: true });
    expect(items[1]).toMatchObject({ kind: "task", overdue: false });
  });

  it("only checklists at the property they are working at", () => {
    const items = toDoNow(
      [
        check({ template_id: "a", location_id: "L1" }),
        check({ template_id: "b", location_id: "L2" }),
      ],
      [],
      { now, today: TODAY, locationId: "L2" },
    );
    expect(items.map((i) => i.key)).toEqual(["checklist:b:L2"]);
  });

  it("a task past its due time is overdue", () => {
    const [item] = toDoNow([], [{ id: "k", title: "x", due_at: "2026-12-10T09:00:00Z" }], {
      now,
      today: TODAY,
      locationId: null,
    });
    expect(item.overdue).toBe(true);
  });
});
