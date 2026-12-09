import { describe, expect, it } from "vitest";
import type { RotaShift } from "./data";
import { dayRows, type DaySort } from "./day-rows";

const DAY = "2026-12-15"; // a Tuesday in GMT, so London time = UTC
const shift = (
  id: string,
  who: string | null,
  from: string,
  to: string,
  extra: Partial<RotaShift> = {},
): RotaShift => ({
  id,
  membership_id: who,
  department_id: null,
  starts_at: `${DAY}T${from}:00Z`,
  ends_at: `${DAY}T${to}:00Z`,
  break_minutes: 0,
  role_label: null,
  notes: null,
  status: "published",
  break_start: null,
  is_training: false,
  changed_since_publish: false,
  required_skill_id: null,
  ...extra,
});
const names = new Map([
  ["tom", "Tom Hughes"],
  ["ade", "Ade Okafor"],
  ["zoe", "Zoe Adams"],
]);
const run = (shifts: RotaShift[], sort: DaySort = "start", extra = {}) =>
  dayRows({ day: DAY, shifts, names, departments: new Map(), bands: [], sort, ...extra });

describe("dayRows", () => {
  it("two shifts make one split row", () => {
    const rows = run([shift("b", "tom", "17:00", "22:00"), shift("a", "tom", "10:00", "14:00")]);
    expect(rows).toHaveLength(1);
    expect(rows[0].split).toBe(true);
    expect(rows[0].shifts.map((s) => s.id)).toEqual(["a", "b"]);
    expect(rows[0].firstStart).toBe(`${DAY}T10:00:00Z`);
    expect(rows[0].lastEnd).toBe(`${DAY}T22:00:00Z`);
    expect(rows[0].workedMinutes).toBe(9 * 60);
  });

  it("open shifts come last", () => {
    const rows = run([
      shift("o1", null, "06:00", "10:00"),
      shift("t", "tom", "12:00", "16:00"),
      shift("o2", null, "07:00", "11:00"),
    ]);
    expect(rows.map((r) => r.membershipId)).toEqual(["tom", null, null]);
    expect(rows[1].shifts[0].id).toBe("o1");
    expect(rows[2].split).toBe(false);
  });

  it("sort by finish", () => {
    const rows = run(
      [shift("t", "tom", "08:00", "20:00"), shift("a", "ade", "12:00", "16:00")],
      "finish",
    );
    expect(rows.map((r) => r.membershipId)).toEqual(["ade", "tom"]);
  });

  it("sort by first and last name", () => {
    const shifts = [
      shift("t", "tom", "08:00", "12:00"),
      shift("a", "ade", "09:00", "12:00"),
      shift("z", "zoe", "10:00", "12:00"),
    ];
    expect(run(shifts, "last").map((r) => r.name)).toEqual([
      "Zoe Adams",
      "Tom Hughes",
      "Ade Okafor",
    ]);
    expect(run(shifts, "first").map((r) => r.name)).toEqual([
      "Ade Okafor",
      "Tom Hughes",
      "Zoe Adams",
    ]);
  });

  it("sort by length uses worked minutes, longest first", () => {
    const rows = run(
      [
        shift("t", "tom", "08:00", "16:00", { break_minutes: 120 }), // 6 h worked
        shift("a", "ade", "09:00", "16:30", { break_minutes: 0 }), // 7.5 h worked
      ],
      "length",
    );
    expect(rows.map((r) => r.membershipId)).toEqual(["ade", "tom"]);
  });

  it("sort by department then start", () => {
    const rows = dayRows({
      day: DAY,
      shifts: [
        shift("t", "tom", "08:00", "12:00", { department_id: "k" }),
        shift("a", "ade", "09:00", "12:00", { department_id: "b" }),
        shift("z", "zoe", "07:00", "12:00", { department_id: "k" }),
      ],
      names,
      departments: new Map([
        ["k", "Kitchen"],
        ["b", "Bar"],
      ]),
      bands: [],
      sort: "department",
    });
    expect(rows.map((r) => r.membershipId)).toEqual(["ade", "zoe", "tom"]);
  });

  it("young band shown for the day", () => {
    const rows = run(
      [shift("t", "tom", "08:00", "12:00"), shift("a", "ade", "08:00", "12:00")],
      "start",
      {
        bands: [
          { membershipId: "tom", band: "u18", fromDate: "2026-12-14", toDate: "2026-12-20" },
          { membershipId: "ade", band: "u16", fromDate: "2026-12-16", toDate: "2026-12-20" },
        ],
      },
    );
    expect(Object.fromEntries(rows.map((r) => [r.membershipId, r.young]))).toEqual({
      tom: "u18",
      ade: null,
    });
  });
});
