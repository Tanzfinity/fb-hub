import { describe, expect, it } from "vitest";
import { onlineBlockers } from "./embed";

describe("onlineBlockers", () => {
  const ready = {
    department: true,
    hours: 7,
    shifts: 3,
    treatments: [
      {
        id: "a",
        name: "Massage",
        online: true,
        archived_at: null,
        price_pence: 8000,
        guests: 1,
        needs_therapist: true,
      },
    ],
    packages: [],
  };
  it("is empty when guests can book", () => {
    expect(onlineBlockers(ready)).toEqual([]);
  });
  it("lists what still stops guests booking", () => {
    expect(
      onlineBlockers({
        department: false,
        hours: 0,
        shifts: 0,
        treatments: [
          { ...ready.treatments[0], price_pence: 0 },
          { ...ready.treatments[0], id: "c", name: "Couples", guests: 2, online: false },
        ],
        packages: [
          { name: "Day for two", online: true, archived_at: null, price_pence: 100, items: ["c"] },
        ],
      }),
    ).toEqual([
      { kind: "department" },
      { kind: "hours" },
      { kind: "price", name: "Massage" },
      { kind: "package", name: "Day for two" },
      { kind: "items" },
    ]);
    expect(onlineBlockers({ ...ready, shifts: 0 })).toEqual([{ kind: "shifts" }]);
  });
});
