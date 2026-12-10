import { describe, expect, it } from "vitest";
import {
  BUSINESS_EVENT_KINDS,
  isBusinessEventKind,
  toBusinessEvent,
  type BusinessEventRow,
} from "./types";

const row = (over: Partial<BusinessEventRow> = {}): BusinessEventRow => ({
  id: "00000000-0000-4000-8000-000000000001",
  organisation_id: "00000000-0000-4000-8000-000000000002",
  location_id: null,
  department_id: null,
  occurred_at: "2026-12-09T10:00:00+00:00",
  kind: "task.completed",
  entity_type: "task",
  entity_id: "00000000-0000-4000-8000-000000000003",
  actor_membership_id: null,
  subject_membership_id: null,
  sensitivity: "operational",
  payload: { priority: "high", source_type: "manual", due_at: null, on_time: null },
  ...over,
});

describe("business event types", () => {
  it("knows the thirteen trigger kinds", () => {
    expect(BUSINESS_EVENT_KINDS).toHaveLength(13);
    expect(isBusinessEventKind("supplier.status_changed")).toBe(true);
    expect(isBusinessEventKind("haccp.version_published")).toBe(true);
    expect(isBusinessEventKind("leave.approved")).toBe(true);
    expect(isBusinessEventKind("leave.cancelled")).toBe(true);
    expect(isBusinessEventKind("shift.unpublished")).toBe(true);
    expect(isBusinessEventKind("test.unknown")).toBe(false);
  });

  it("maps a row to a typed event", () => {
    const e = toBusinessEvent(row());
    expect(e?.kind).toBe("task.completed");
    if (e?.kind === "task.completed") expect(e.payload.priority).toBe("high");
    expect(e?.organisationId).toBe("00000000-0000-4000-8000-000000000002");
  });

  it("skips unknown kinds and non-object payloads", () => {
    expect(toBusinessEvent(row({ kind: "stock.counted" }))).toBeNull();
    expect(toBusinessEvent(row({ payload: [1, 2] }))).toBeNull();
    expect(toBusinessEvent(row({ payload: null }))).toBeNull();
  });
});
