import { describe, expect, it } from "vitest";
import { nameRepeatedDepartments } from "./department-labels";

describe("nameRepeatedDepartments", () => {
  it("adds the property to departments that share a name, and leaves the rest alone", () => {
    const places = [
      { id: "h", name: "House" },
      { id: "b", name: "Brasserie" },
    ];
    const list = [
      { id: "1", name: "Bar", location_id: "h" },
      { id: "2", name: "Kitchen", location_id: "h" },
      { id: "3", name: "kitchen", location_id: "b" },
      { id: "4", name: "Kitchen", location_id: null },
    ];
    expect(nameRepeatedDepartments(list, places).map((d) => d.name)).toEqual([
      "Bar",
      "Kitchen (House)",
      "kitchen (Brasserie)",
      "Kitchen",
    ]);
  });
});
