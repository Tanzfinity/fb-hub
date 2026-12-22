import { describe, expect, it } from "vitest";
import { lastOfItsKind } from "./last-department";

const kitchen = { id: "k", kind: "kitchen", location_id: "a" };
const pastry = { id: "p", kind: "kitchen", location_id: "a" };
const rooms = { id: "h", kind: "housekeeping", location_id: "a" };
const office = { id: "m", kind: "management", location_id: "a" };

describe("lastOfItsKind", () => {
  it("warns when the last kitchen goes and other departments stay", () => {
    expect(lastOfItsKind(kitchen, [kitchen, rooms], "a")).toBe("kitchen");
  });
  it("stays quiet when another of the kind is there, or covers every property", () => {
    expect(lastOfItsKind(kitchen, [kitchen, pastry, rooms], "a")).toBeNull();
    expect(
      lastOfItsKind(kitchen, [kitchen, rooms, { ...pastry, location_id: null }], "a"),
    ).toBeNull();
  });
  it("does not count another property's department", () => {
    expect(lastOfItsKind(kitchen, [kitchen, rooms, { ...pastry, location_id: "b" }], "a")).toBe(
      "kitchen",
    );
  });
  it("stays quiet when nobody would take the work over, or the kind owns none", () => {
    expect(lastOfItsKind(kitchen, [kitchen], "a")).toBeNull();
    expect(lastOfItsKind(office, [office, rooms], "a")).toBeNull();
  });
});
