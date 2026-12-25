import { describe, expect, it } from "vitest";
import { PEOPLE_IMPORT_MAX_ROWS, parsePeopleRows, type PeopleImportContext } from "./people-import";

const ctx: PeopleImportContext = {
  roles: [
    { id: "r-team", key: "team_member", name: "Team member", assignable: true },
    { id: "r-admin", key: "admin", name: "Admin", assignable: false },
  ],
  locations: [
    { id: "l-1", name: "The Grand" },
    { id: "l-2", name: "Harbour Inn" },
  ],
  departments: [
    { id: "d-1", name: "Kitchen", locationId: "l-1" },
    { id: "d-2", name: "Kitchen", locationId: "l-2" },
    { id: "d-3", name: "Bar", locationId: "l-2" },
  ],
  positions: [{ id: "p-1", name: "Chef de partie" }],
  memberEmails: new Set(["old@example.com"]),
  invitedEmails: new Set(["waiting@example.com"]),
};

const HEADER = [
  "First name",
  "Last name",
  "Email",
  "Role",
  "Property",
  "Department",
  "Job position",
  "Start date",
];

describe("parsePeopleRows", () => {
  it("reads a full row and matches names without regard to case", () => {
    const out = parsePeopleRows(
      [
        HEADER,
        [
          " Ana ",
          "Ionescu",
          "Ana@Example.com ",
          "team member",
          "the grand",
          "KITCHEN",
          "chef de partie",
          "04/01/2027",
        ],
      ],
      ctx,
    );
    expect(out.problems).toEqual([]);
    expect(out.rows).toEqual([
      {
        line: 2,
        email: "ana@example.com",
        fullName: "Ana Ionescu",
        roleId: "r-team",
        roleName: "Team member",
        locationId: "l-1",
        locationName: "The Grand",
        departmentId: "d-1",
        departmentName: "Kitchen",
        positionId: "p-1",
        positionName: "Chef de partie",
        startsOn: "2027-01-04",
        status: "ready",
        issues: [],
      },
    ]);
  });

  it("accepts header aliases, a single name column, a role key and optional columns left out", () => {
    const out = parsePeopleRows(
      [
        ["Full name", "E-mail address", "Role"],
        ["Bo Li", "bo@example.com", "team_member"],
      ],
      ctx,
    );
    expect(out.rows[0]).toMatchObject({
      fullName: "Bo Li",
      email: "bo@example.com",
      roleId: "r-team",
      locationId: null,
      departmentId: null,
      positionId: null,
      startsOn: null,
      status: "ready",
    });
  });

  it("needs Email and Role columns", () => {
    expect(
      parsePeopleRows(
        [
          ["Name", "Email"],
          ["A", "a@example.com"],
        ],
        ctx,
      ).problems,
    ).toEqual(["noHeader"]);
  });

  it("explains each problem on a row and leaves the row out", () => {
    const out = parsePeopleRows(
      [
        HEADER,
        ["A", "", "not-an-email", "Team member", "", "", "", ""],
        ["B", "", "b@example.com", "", "", "", "", ""],
        ["C", "", "c@example.com", "Chef", "", "", "", ""],
        ["D", "", "d@example.com", "Admin", "", "", "", ""],
        ["E", "", "e@example.com", "Team member", "Nowhere", "", "", ""],
        ["F", "", "f@example.com", "Team member", "The Grand", "Bar", "", ""],
        ["G", "", "g@example.com", "Team member", "", "Kitchen", "Chef de partie", ""],
        ["H", "", "h@example.com", "Team member", "The Grand", "", "Sommelier", ""],
        ["I", "", "i@example.com", "Team member", "", "", "", "12/31/2027"],
        ["J", "", "j@example.com", "Team member", "", "", "", "01/01/1999"],
      ],
      ctx,
    );
    expect(out.rows.map((r) => [r.line, r.status, r.issues])).toEqual([
      [2, "problem", ["email"]],
      [3, "problem", ["role"]],
      [4, "problem", ["role"]],
      [5, "problem", ["roleNotAllowed"]],
      [6, "problem", ["property"]],
      [7, "problem", ["department"]],
      [8, "problem", ["propertyNeeded"]],
      [9, "problem", ["position"]],
      [10, "problem", ["date"]],
      [11, "problem", ["date"]],
    ]);
  });

  it("marks every copy of an email repeated in the file", () => {
    const out = parsePeopleRows(
      [
        ["Email", "Role"],
        ["x@example.com", "Team member"],
        ["X@EXAMPLE.COM", "Team member"],
        ["y@example.com", "Team member"],
      ],
      ctx,
    );
    expect(out.rows.map((r) => r.issues)).toEqual([["duplicate"], ["duplicate"], []]);
  });

  it("tells apart people already in the team and people already invited", () => {
    const out = parsePeopleRows(
      [
        ["Email", "Role"],
        ["Old@example.com", "Team member"],
        ["waiting@example.com", "Team member"],
      ],
      ctx,
    );
    expect(out.rows.map((r) => r.status)).toEqual(["existing", "invited"]);
  });

  it("refuses a name over 120 characters", () => {
    const out = parsePeopleRows(
      [
        ["Name", "Email", "Role"],
        ["x".repeat(121), "z@example.com", "Team member"],
      ],
      ctx,
    );
    expect(out.rows[0].issues).toEqual(["name"]);
  });

  it("reports an empty file and a file over the row limit", () => {
    expect(parsePeopleRows([["Email", "Role"]], ctx).problems).toEqual(["empty"]);
    const many = Array.from({ length: PEOPLE_IMPORT_MAX_ROWS + 1 }, (_, i) => [
      `p${i}@example.com`,
      "Team member",
    ]);
    const out = parsePeopleRows([["Email", "Role"], ...many], ctx);
    expect(out.problems).toEqual(["tooMany"]);
    expect(out.rows).toEqual([]);
  });

  it("needs a property on every row for someone who manages only their own", () => {
    const out = parsePeopleRows(
      [HEADER, ["A", "", "a@example.com", "Team member", "", "", "", ""]],
      { ...ctx, propertyRequired: true },
    );
    expect(out.rows[0]).toMatchObject({ status: "problem", issues: ["propertyMissing"] });
  });

  it("marks an address with an open invitation at a place the person does not manage", () => {
    const row = (email: string) => ["A", "", email, "Team member", "The Grand", "", "", ""];
    const out = parsePeopleRows([HEADER, row("Open@example.com"), row("free@example.com")], {
      ...ctx,
      elsewhereEmails: new Set(["open@example.com"]),
    });
    expect(out.rows.map((r) => [r.status, r.issues])).toEqual([
      ["problem", ["openElsewhere"]],
      ["ready", []],
    ]);
  });
});
