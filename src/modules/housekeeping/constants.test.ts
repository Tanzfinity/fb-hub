import { describe, expect, it } from "vitest";
import {
  compareRoomNumbers,
  countStates,
  filterRooms,
  floorLabel,
  groupRooms,
  parseRoomNumbers,
  parseTime,
  roomState,
  sortRooms,
  type BoardRoom,
} from "./constants";

const room = (over: Partial<BoardRoom>): BoardRoom => ({
  room_id: over.number ?? "x",
  number: "1",
  floor: null,
  zone: null,
  occupancy: "vacant",
  cleanliness: "dirty",
  service: "in_service",
  priority: 0,
  assigned_to: null,
  ...over,
});

describe("roomState", () => {
  it("needs an inspection before a clean room is ready when inspection is required", () => {
    expect(roomState(room({ cleanliness: "clean" }), true)).toBe("to_inspect");
    expect(roomState(room({ cleanliness: "inspected" }), true)).toBe("ready");
  });
  it("treats a clean room as ready when inspection is not required", () => {
    expect(roomState(room({ cleanliness: "clean" }), false)).toBe("ready");
  });
  it("puts out-of-order first, whatever the cleanliness", () => {
    expect(roomState(room({ cleanliness: "inspected", service: "out_of_order" }), true)).toBe(
      "out_of_order",
    );
    expect(roomState(room({ service: "out_of_service" }), false)).toBe("out_of_order");
  });
  it("maps dirty and in progress", () => {
    expect(roomState(room({}), true)).toBe("dirty");
    expect(roomState(room({ cleanliness: "in_progress" }), true)).toBe("in_progress");
  });
});

describe("filterRooms", () => {
  const rooms = [
    room({ number: "1", assigned_to: "me" }),
    room({ number: "2", cleanliness: "in_progress" }),
    room({ number: "3", cleanliness: "clean" }),
    room({ number: "4", cleanliness: "inspected" }),
    room({ number: "5", cleanliness: "clean", service: "out_of_order" }),
  ];
  const nums = (rs: BoardRoom[]) => rs.map((r) => r.number);
  it("filters by assignee, dirty, to inspect and ready", () => {
    expect(nums(filterRooms(rooms, "mine", "me", true))).toEqual(["1"]);
    expect(nums(filterRooms(rooms, "dirty", "me", true))).toEqual(["1", "2"]);
    expect(nums(filterRooms(rooms, "inspect", "me", true))).toEqual(["3"]);
    expect(nums(filterRooms(rooms, "ready", "me", true))).toEqual(["4"]);
    expect(nums(filterRooms(rooms, "ready", "me", false))).toEqual(["3", "4"]);
    expect(filterRooms(rooms, "all", "me", true)).toHaveLength(5);
  });
});

describe("sortRooms and groupRooms", () => {
  it("orders by priority, then arrivals, then natural room number", () => {
    const sorted = sortRooms([
      room({ number: "10" }),
      room({ number: "2" }),
      room({ number: "3", occupancy: "arriving" }),
      room({ number: "9", priority: 2 }),
    ]);
    expect(sorted.map((r) => r.number)).toEqual(["9", "3", "2", "10"]);
  });
  it("groups by floor, then area, with unlabelled rooms last", () => {
    const groups = groupRooms([
      room({ number: "201", floor: "2" }),
      room({ number: "Lodge" }),
      room({ number: "101", floor: "1" }),
      room({ number: "G1", zone: "Garden" }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(["1", "2", "Garden", null]);
    expect(groups.map((g) => g.kind)).toEqual(["floor", "floor", "area", null]);
  });
  it("keeps a floor and an area with the same name apart", () => {
    const groups = groupRooms([
      room({ number: "1", zone: "2" }),
      room({ number: "2", floor: "2" }),
    ]);
    expect(groups.map((g) => [g.kind, g.label])).toEqual([
      ["floor", "2"],
      ["area", "2"],
    ]);
  });
  it("compares numbers naturally", () => {
    expect(compareRoomNumbers("2", "10")).toBeLessThan(0);
    expect(compareRoomNumbers("101", "101A")).toBeLessThan(0);
  });
  it("counts states", () => {
    expect(
      countStates(
        [room({}), room({ cleanliness: "clean" }), room({ service: "out_of_order" })],
        true,
      ),
    ).toEqual({ out_of_order: 1, dirty: 1, in_progress: 0, to_inspect: 1, ready: 0 });
  });
});

describe("parseRoomNumbers", () => {
  it("expands ranges and keeps names", () => {
    expect(parseRoomNumbers("101-103, Garden Suite\n201")).toEqual([
      "101",
      "102",
      "103",
      "Garden Suite",
      "201",
    ]);
  });
  it("keeps leading zeros when both ends have the same width", () => {
    expect(parseRoomNumbers("01-03")).toEqual(["01", "02", "03"]);
  });
  it("rejects backwards ranges, duplicates, long names, empty input and too many rooms", () => {
    expect(parseRoomNumbers("12-10")).toBeNull();
    expect(parseRoomNumbers("101, 101")).toBeNull();
    expect(parseRoomNumbers("1-3, 2")).toBeNull();
    expect(parseRoomNumbers("x".repeat(21))).toBeNull();
    expect(parseRoomNumbers(" , ")).toBeNull();
    expect(parseRoomNumbers("1-201")).toBeNull();
  });
});

describe("parseTime", () => {
  it("accepts 24-hour times only", () => {
    expect(parseTime("15:00")).toBe("15:00");
    expect(parseTime("09:30:00")).toBe("09:30");
    expect(parseTime("24:00")).toBeNull();
    expect(parseTime("3pm")).toBeNull();
  });
});

describe("floorLabel", () => {
  const withWord = (label: string) => `Floor ${label}`;
  it("adds the word to a bare number or name", () => {
    expect(floorLabel("2", withWord)).toBe("Floor 2");
    expect(floorLabel("Mezzanine", withWord)).toBe("Floor Mezzanine");
  });
  it.each(["First floor", "Ground Floor", "Floor 3"])("leaves %s as it was typed", (floor) => {
    expect(floorLabel(floor, withWord)).toBe(floor);
  });
});
