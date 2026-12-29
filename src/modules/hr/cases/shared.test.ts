import { describe, expect, it } from "vitest";
import { canMean, namedPeople, readersLeft, toNamed, writesAbout } from "./shared";

const readers = [
  { user_id: "a", name: "Amelia Hart", role: "HR" },
  { user_id: "j", name: "James Hale", role: "Owner" },
];
const team = [
  { userId: "a", name: "Amelia Hart", role: "HR" },
  { userId: "d", name: "Daniel Frost", role: "Bar manager" },
  { userId: "s1", name: "Sam Lee", role: "Chef" },
  { userId: "s2", name: "Sam Lee", role: "Porter" },
];

describe("who can still read a report", () => {
  it("leaves out everybody it is about, chosen or typed in any way", () => {
    expect(
      readersLeft(readers, [{ user_id: "a", name: "Amelia Hart" }]).map((r) => r.user_id),
    ).toEqual(["j"]);
    for (const name of [
      "amelia hart",
      " AMELIA ",
      "Hart",
      "Amélia Hart",
      "Amelia Hart (HR)",
      "Hart, Amelia",
    ])
      expect(
        readersLeft(readers, [{ name }]).map((r) => r.user_id),
        name,
      ).toEqual(["j"]);
    expect(readersLeft(readers, [{ name: "Amelia" }, { name: "James Hale" }])).toEqual([]);
  });
  it("keeps readers for other names and for none", () => {
    expect(readersLeft(readers, [])).toHaveLength(2);
    expect(
      readersLeft(readers, [{ name: "A guest" }, { user_id: "d", name: "Daniel Frost" }]),
    ).toHaveLength(2);
    expect(canMean("", "Amelia Hart")).toBe(false);
    expect(canMean("Hartley", "Amelia Hart")).toBe(false);
  });
});

describe("the name box", () => {
  it("counts a name nobody pressed Add for", () => {
    expect(namedPeople([], "Amelia  Hart ", team)).toEqual([{ user_id: "a", name: "Amelia Hart" }]);
    expect(namedPeople([{ name: "A guest" }], "x", team)).toEqual([{ name: "A guest" }]);
  });
  it("two people with one name stay a name, so that both are shut out", () => {
    expect(toNamed("sam lee", team)).toEqual({ name: "sam lee" });
  });
});

it("sees the reader's own name in the text", () => {
  expect(writesAbout("Then Amelia's friend said…", "Amelia Hart")).toBe(true);
  expect(writesAbout("On Saturday in the bar", "Amelia Hart")).toBe(false);
});
