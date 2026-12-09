import { describe, expect, it } from "vitest";
import { assignmentLines, sortQualifications } from "./record";

const names = {
  places: new Map([
    ["loc-a", "The Anchor"],
    ["loc-b", "Bay Hotel"],
  ]),
  departments: new Map([["d-k", "Kitchen"]]),
  positions: new Map([["p-chef", "Chef de partie"]]),
};

describe("assignmentLines", () => {
  it("names the property, department and position; the primary assignment first", () => {
    const lines = assignmentLines(
      [
        {
          id: "1",
          location_id: "loc-a",
          department_id: null,
          job_title: "Cover",
          job_position_id: null,
          is_primary: false,
        },
        {
          id: "2",
          location_id: "loc-b",
          department_id: "d-k",
          job_title: "Chef",
          job_position_id: "p-chef",
          is_primary: true,
        },
      ],
      names,
    );
    expect(lines).toEqual([
      {
        id: "2",
        place: "Bay Hotel",
        department: "Kitchen",
        position: "Chef de partie",
        primary: true,
      },
      { id: "1", place: "The Anchor", department: null, position: "Cover", primary: false },
    ]);
  });

  it("falls back to the job title, then to nothing; unreadable names stay empty", () => {
    const [line] = assignmentLines(
      [
        {
          id: "3",
          location_id: "loc-x",
          department_id: "d-x",
          job_title: "  ",
          job_position_id: "p-gone",
          is_primary: null,
        },
      ],
      names,
    );
    expect(line).toEqual({ id: "3", place: "", department: "", position: null, primary: false });
  });
});

describe("sortQualifications", () => {
  it("puts expired and missing qualifications first", () => {
    const rows = sortQualifications([
      { qualification_name: "Food hygiene", status: "valid", expires_on: null },
      { qualification_name: "First aid", status: "expiring", expires_on: "2026-12-20" },
      { qualification_name: "Fire marshal", status: "expired", expires_on: "2026-11-01" },
      { qualification_name: "Allergens", status: "missing", expires_on: null },
    ]);
    expect(rows.map((r) => r.status)).toEqual(["expired", "missing", "expiring", "valid"]);
  });
});
