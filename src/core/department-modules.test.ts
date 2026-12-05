import { describe, expect, it } from "vitest";
import {
  departmentModulesToSave,
  departmentRestriction,
  ticksForDepartment,
} from "./department-modules";

const AVAILABLE = ["food_safety", "allergens", "stock"];

describe("departmentModulesToSave", () => {
  it("saves an empty list (not restricted) when every box is ticked", () => {
    expect(departmentModulesToSave(["stock", "allergens", "food_safety"], AVAILABLE)).toEqual([]);
  });
  it("saves the ticked modules when some are unticked", () => {
    expect(departmentModulesToSave(["food_safety", "allergens"], AVAILABLE)).toEqual([
      "allergens",
      "food_safety",
    ]);
  });
  it("ignores ticks for modules that are not offered", () => {
    expect(departmentModulesToSave(["food_safety", "rota"], AVAILABLE)).toEqual(["food_safety"]);
  });
  it("refuses no ticks at all", () => {
    expect(departmentModulesToSave([], AVAILABLE)).toBeNull();
  });
});

describe("ticksForDepartment", () => {
  it("ticks everything for an unrestricted department", () => {
    expect(ticksForDepartment([], AVAILABLE)).toEqual(new Set(AVAILABLE));
  });
  it("ticks only the listed modules for a restricted department", () => {
    expect(ticksForDepartment(["stock"], AVAILABLE)).toEqual(new Set(["stock"]));
  });
});

describe("departmentRestriction", () => {
  it("is not restricted with no saved rows", () => {
    expect(departmentRestriction([], AVAILABLE)).toEqual({
      restricted: false,
      ticks: new Set(AVAILABLE),
      noneOn: false,
    });
  });
  it("stays restricted when every saved module is switched off", () => {
    // the database still limits this department to Events, which is off
    expect(departmentRestriction(["events"], AVAILABLE)).toEqual({
      restricted: true,
      ticks: new Set(),
      noneOn: true,
    });
  });
  it("ticks the saved modules that are on", () => {
    expect(departmentRestriction(["events", "stock"], AVAILABLE)).toEqual({
      restricted: true,
      ticks: new Set(["stock"]),
      noneOn: false,
    });
  });
});
