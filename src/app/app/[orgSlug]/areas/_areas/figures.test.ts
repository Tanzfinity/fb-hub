import { describe, expect, it } from "vitest";
import type { ChecklistToday, EventToday, ShiftsToday } from "../../_dashboard/data";
import type { FoodSafetyRow } from "@/modules/reporting/insights";
import { AREA_FIGURE_SOURCES, areaFigures, type FigureInputs } from "./figures";

const base = "/app/oakmere";
const today = "2026-12-11";
const HIDDEN = { data: null, error: "hidden" } as const;
const FAILED = { data: null, error: "failed" } as const;
const ok = <T>(data: T) => ({ data, error: null }) as const;

const check = (over: Partial<ChecklistToday>): ChecklistToday => ({
  template_id: "t",
  template_name: "Opening",
  location_id: "l1",
  location_name: "Oakmere",
  category: "opening",
  due_time: null,
  run_id: null,
  run_status: null,
  is_overdue: false,
  version_id: "v",
  ...over,
});
const event = (guests: number, final: number | null = null): EventToday => ({
  id: String(guests),
  title: "Wedding",
  starts_at: `${today}T12:00:00Z`,
  event_type: "wedding",
  guests,
  final_guests: final,
  status: "confirmed",
});
const fs = (over: Partial<FoodSafetyRow>): FoodSafetyRow =>
  ({
    location_id: "l1",
    name: "Oakmere",
    readings: 10,
    out_of_range: 0,
    equipment_days: 7,
    equipment_days_logged: 7,
    cleaning_due: 5,
    cleaning_done: 5,
    cleaning_late: 0,
    cleaning_missed: 0,
    deliveries: 2,
    deliveries_rejected: 0,
    deliveries_with_issue: 0,
    incidents: 0,
    incidents_open: 0,
    actions_opened: 0,
    ...over,
  }) as FoodSafetyRow;
const noShifts: ShiftsToday = {
  now: `${today}T10:00:00Z`,
  timeOn: false,
  shifts: [],
  entries: [],
  openBreaks: new Set(),
  onLeave: new Set(["p1", "p2"]),
};

const run = (area: Parameters<typeof areaFigures>[0], inputs: FigureInputs) =>
  areaFigures(area, inputs, { base, today, scopeMode: "one" });
const keys = (f: ReturnType<typeof run>) => f.map((x) => x.key);
const byKey = (f: ReturnType<typeof run>, k: string) => f.find((x) => x.key === k)!;

describe("AREA_FIGURE_SOURCES: each area reads only what its figures need", () => {
  it("lists the loaders per area, and none for areas without a dashboard figure row", () => {
    expect(AREA_FIGURE_SOURCES.operations).toEqual(["checks", "approvals"]);
    expect(AREA_FIGURE_SOURCES.fnb).toEqual(["forecasts", "events", "allergens"]);
    expect(AREA_FIGURE_SOURCES.people).toEqual(["shifts", "approvals"]);
    expect(AREA_FIGURE_SOURCES.finance).toEqual(["labour"]);
    expect(AREA_FIGURE_SOURCES.safety).toEqual(["checks", "foodSafety"]);
    expect(AREA_FIGURE_SOURCES.intelligence).toBeUndefined();
    expect(AREA_FIGURE_SOURCES.briefing).toBeUndefined();
  });
});

describe("areaFigures: real figures only (owner, 11/12/2026)", () => {
  it("Operations: checks done of due, overdue checks and decisions waiting, with links", () => {
    const f = run("operations", {
      checks: ok([check({ run_status: "completed" }), check({ is_overdue: true }), check({})]),
      approvals: ok(4),
    });
    expect(keys(f)).toEqual(["checksDone", "checksOverdue", "approvals"]);
    expect(byKey(f, "checksDone")).toMatchObject({
      value: { done: 1, total: 3 },
      missing: null,
      href: `${base}/checklists`,
    });
    expect(byKey(f, "checksOverdue").value).toBe(1);
    expect(byKey(f, "approvals")).toMatchObject({ value: 4, href: `${base}/approvals` });
  });

  it("leaves out a figure the person may not see (gate closed)", () => {
    const f = run("operations", { checks: ok([check({})]), approvals: HIDDEN });
    expect(keys(f)).toEqual(["checksDone", "checksOverdue"]);
  });

  it("says Unavailable for a failed read, never 0", () => {
    const f = run("operations", { checks: FAILED, approvals: ok(0) });
    expect(byKey(f, "checksDone")).toMatchObject({ value: null, missing: "unavailable" });
    expect(byKey(f, "checksOverdue")).toMatchObject({ value: null, missing: "unavailable" });
    expect(byKey(f, "approvals")).toMatchObject({ value: 0, missing: null });
  });

  it("says No data when there are no checklists today (not 0 of 0)", () => {
    const f = run("operations", { checks: ok([]), approvals: HIDDEN });
    expect(byKey(f, "checksDone")).toMatchObject({ value: null, missing: "noData" });
    expect(byKey(f, "checksOverdue")).toMatchObject({ value: null, missing: "noData" });
  });

  it("Food & Beverage: covers, events today, guests (final numbers first), dishes approved", () => {
    const f = run("fnb", {
      forecasts: ok([{ day: today, covers: 120 }]),
      events: ok([event(80, 85), event(40)]),
      allergens: ok({ approved: 30, total: 32 }),
    });
    expect(keys(f)).toEqual(["covers", "eventsToday", "eventGuests", "dishesApproved"]);
    expect(byKey(f, "covers")).toMatchObject({ value: 120, href: `${base}/rota/week-plan` });
    expect(byKey(f, "eventsToday")).toMatchObject({ value: 2, href: `${base}/events` });
    expect(byKey(f, "eventGuests").value).toBe(125);
    expect(byKey(f, "dishesApproved")).toMatchObject({
      value: { done: 30, total: 32 },
      href: `${base}/allergens`,
    });
  });

  it("Food & Beverage: no events today is a real 0 events, and guests then say No data", () => {
    const f = run("fnb", {
      forecasts: HIDDEN,
      events: ok([]),
      allergens: ok({ approved: 0, total: 0 }),
    });
    expect(keys(f)).toEqual(["eventsToday", "eventGuests", "dishesApproved"]);
    expect(byKey(f, "eventsToday")).toMatchObject({ value: 0, missing: null });
    expect(byKey(f, "eventGuests")).toMatchObject({ value: null, missing: "noData" });
    expect(byKey(f, "dishesApproved")).toMatchObject({ value: null, missing: "noData" });
  });

  it("People: on shift now of rostered, on leave today, decisions waiting", () => {
    const f = run("people", { shifts: ok(noShifts), approvals: ok(2) });
    expect(keys(f)).toEqual(["onShift", "onLeave", "approvals"]);
    expect(byKey(f, "onShift")).toMatchObject({ href: `${base}/rota?view=day` });
    expect(byKey(f, "onLeave")).toMatchObject({ value: 2, href: `${base}/rota?view=day` });
  });

  it("Finance: labour this week against budget; asks for one property when all are chosen", () => {
    const shown = run("finance", {
      labour: ok({ kind: "shown", pence: 123_400, budgetPence: 150_000 }),
    });
    expect(shown).toEqual([
      expect.objectContaining({
        key: "labour",
        value: { pence: 123_400, budgetPence: 150_000 },
        href: `${base}/rota/week-plan`,
      }),
    ]);
    const all = run("finance", { labour: ok({ kind: "chooseProperty" }) });
    expect(all[0]).toMatchObject({ value: null, missing: "chooseProperty" });
    expect(run("finance", { labour: HIDDEN })).toEqual([]);
  });

  it("Safety: overdue checks and the last 7 days' food safety problems, summed over properties", () => {
    const f = run("safety", {
      checks: ok([check({ is_overdue: true }), check({ is_overdue: true })]),
      foodSafety: ok([
        fs({ out_of_range: 2, incidents_open: 1, deliveries_rejected: 1, cleaning_missed: 0 }),
        fs({ location_id: "l2", out_of_range: 1, cleaning_missed: 3 }),
      ]),
    });
    expect(keys(f)).toEqual([
      "checksOverdue",
      "tempsOutOfRange",
      "incidentsOpen",
      "deliveriesRejected",
      "cleaningMissed",
    ]);
    expect(byKey(f, "tempsOutOfRange")).toMatchObject({ value: 3, href: `${base}/food-safety` });
    expect(byKey(f, "incidentsOpen").value).toBe(1);
    expect(byKey(f, "deliveriesRejected").value).toBe(1);
    expect(byKey(f, "cleaningMissed").value).toBe(3);
  });

  it("Safety: no food safety records this week says No data", () => {
    const f = run("safety", { checks: HIDDEN, foodSafety: ok([]) });
    expect(f.every((x) => x.missing === "noData")).toBe(true);
  });

  it("an area without figures (Daily Briefing) gives none", () => {
    expect(run("briefing", {})).toEqual([]);
  });
});
