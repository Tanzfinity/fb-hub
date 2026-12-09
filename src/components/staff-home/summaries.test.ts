import { describe, expect, it } from "vitest";
import { proceduresForPerson, requestSummary } from "./summaries";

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
