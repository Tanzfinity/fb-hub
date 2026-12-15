import { describe, expect, it } from "vitest";
import { HOUSEKEEPING_REPORT_KINDS, housekeepingWhat } from "./housekeeping-rows";

describe("housekeeping report rows", () => {
  it("fetches the service and fault events as well as cleaning", () => {
    expect(HOUSEKEEPING_REPORT_KINDS).toEqual([
      "clean_finished",
      "inspected",
      "sent_back",
      "service",
      "fault_reported",
    ]);
  });

  it("names a room taken out of order for a repair job, in red", () => {
    expect(
      housekeepingWhat({ kind: "service", to_value: "out_of_order", mt_job_id: "j1" }, null),
    ).toEqual({ key: "event.outOfOrderJob", bad: true });
    expect(
      housekeepingWhat({ kind: "service", to_value: "out_of_order", mt_job_id: null }, null),
    ).toEqual({ key: "event.outOfOrder", bad: true });
  });

  it("names a room back in service and one taken out of service", () => {
    expect(
      housekeepingWhat({ kind: "service", to_value: "in_service", mt_job_id: "j1" }, null),
    ).toEqual({ key: "event.backInService", bad: false });
    expect(
      housekeepingWhat({ kind: "service", to_value: "out_of_service", mt_job_id: null }, null),
    ).toEqual({ key: "event.outOfService", bad: false });
  });

  it("marks a reported fault in red", () => {
    expect(
      housekeepingWhat({ kind: "fault_reported", to_value: null, mt_job_id: "j1" }, null),
    ).toEqual({ key: "event.fault_reported", bad: true });
  });

  it("keeps the cleaning rows as they were", () => {
    expect(
      housekeepingWhat({ kind: "clean_finished", to_value: null, mt_job_id: null }, null),
    ).toEqual({
      key: "event.clean_finished",
      bad: false,
    });
    expect(
      housekeepingWhat({ kind: "clean_finished", to_value: null, mt_job_id: null }, "15:00"),
    ).toEqual({
      key: "event.cleanedLate",
      bad: true,
    });
    expect(housekeepingWhat({ kind: "sent_back", to_value: null, mt_job_id: null }, null)).toEqual({
      key: "event.sent_back",
      bad: true,
    });
  });
});
