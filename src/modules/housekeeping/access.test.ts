import { describe, expect, it } from "vitest";
import { coverFrom, type DepartmentKind } from "@/core/department-cover";
import type { Workspace } from "@/core/tenancy";
import { housekeepingAccess } from "./access";

/** What a default department manager holds. */
const MANAGER = [
  "housekeeping.view",
  "housekeeping.clean",
  "housekeeping.inspect",
  "housekeeping.manage",
  "housekeeping.occupancy",
  "housekeeping.lost_dispose",
];
const person = (keys: string[], departments: string[] = []) =>
  ({ permissions: new Set(keys), departmentIds: new Set(departments) }) as unknown as Workspace;
const cover = (kind: DepartmentKind, absent = false) =>
  coverFrom({ rows: [{ kind, location_id: "a", department_absent: absent }] });
const keys = (ws: Workspace) => [...ws.permissions].map((k) => k.split(".")[1]);

describe("housekeepingAccess", () => {
  it("gives the housekeeping manager everything", () => {
    const a = housekeepingAccess(person(MANAGER), cover("housekeeping"), "a");
    expect(a).toMatchObject({ limited: false, cleans: true, ownerDetails: true, offSale: true });
    expect(a.ws.permissions.size).toBe(MANAGER.length);
  });

  it("leaves reception the board, occupancy and taking a faulty room off sale", () => {
    const a = housekeepingAccess(person(MANAGER), cover("reception"), "a");
    expect(keys(a.ws)).toEqual(["view", "clean", "occupancy"]);
    expect(a).toMatchObject({ limited: true, cleans: false, ownerDetails: false, offSale: true });
  });

  it("leaves another department the board, faults and found items only", () => {
    const a = housekeepingAccess(person(MANAGER, ["rest"]), coverFrom({ rows: [] }), "a");
    expect(keys(a.ws)).toEqual(["view", "clean"]);
    expect(a).toMatchObject({ limited: true, cleans: false, ownerDetails: false, offSale: false });
  });

  it("lets a department plan and clean a room it keeps, not set it up", () => {
    const a = housekeepingAccess(person(MANAGER, ["rest"]), coverFrom({ rows: [] }), "a", "rest");
    expect(keys(a.ws)).toEqual(["view", "clean", "inspect", "occupancy"]);
    expect(a).toMatchObject({ cleans: true, offSale: true, ownerDetails: false });
  });

  it("never opens owner details where the property has no housekeeping department", () => {
    const a = housekeepingAccess(person(MANAGER), cover("housekeeping", true), "a");
    expect(a).toMatchObject({ limited: false, ownerDetails: false });
  });

  it("does not call a room attendant limited", () => {
    const a = housekeepingAccess(
      person(["housekeeping.view", "housekeeping.clean"]),
      cover("housekeeping"),
      "a",
    );
    expect(a).toMatchObject({ limited: false, cleans: true, ownerDetails: false });
  });
});
