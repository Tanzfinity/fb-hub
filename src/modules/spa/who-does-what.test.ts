import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/core/action-result";
import { changedPeople, saveChanged, ticked, withTick, type Ticks } from "./who-does-what";

const treatments = [
  { id: "t1", name: "Massage" },
  { id: "t2", name: "Facial" },
  { id: "t3", name: "Manicure" },
];
// "old" is a treatment no longer offered: it has no tick box here, as before.
const people = [
  { id: "isla", name: "Isla", linked: ["t2", "t1", "old"] },
  { id: "noah", name: "Noah", linked: ["t1"] },
  { id: "sam", name: "Sam", linked: [] },
];
const words = { nothing: "Nothing was changed.", failed: (n: string, m: string) => `${n}: ${m}` };
const sent = (action: ReturnType<typeof vi.fn>) =>
  action.mock.calls.map(([, fd]: FormData[]) => ({
    orgSlug: fd.get("orgSlug"),
    locationId: fd.get("locationId"),
    membershipId: fd.get("membershipId"),
    treatments: fd.getAll("treatments"),
    fields: [...new Set([...fd.keys()])].sort(),
  }));
const ok = () =>
  vi.fn(async (): Promise<ActionResult> => ({ status: "success", message: "Saved" }));
const save = (ticks: Ticks, action: ReturnType<typeof ok>) =>
  saveChanged({ orgSlug: "x", locationId: "lodge", treatments, people, ticks, action, words });

describe("who does what, with one Save", () => {
  it("sends each changed person their ticks and the property they belong to", async () => {
    let ticks: Ticks = {};
    ticks = withTick(ticks, "isla", "t2", false);
    ticks = withTick(ticks, "isla", "t3", true);
    ticks = withTick(ticks, "sam", "t1", true);
    const action = ok();
    const result = await save(ticks, action);
    expect(sent(action)).toEqual([
      {
        orgSlug: "x",
        locationId: "lodge",
        membershipId: "isla",
        // Every ticked box, in the order of the list; nothing for the unticked ones.
        treatments: ["t1", "t3"],
        fields: ["locationId", "membershipId", "orgSlug", "treatments"],
      },
      {
        orgSlug: "x",
        locationId: "lodge",
        membershipId: "sam",
        treatments: ["t1"],
        fields: ["locationId", "membershipId", "orgSlug", "treatments"],
      },
    ]);
    expect(result.result).toMatchObject({ status: "success", message: "Saved" });
    expect(result.saved).toEqual(["isla", "sam"]);
  });

  it("sends an empty list for someone whose last tick was taken away", async () => {
    const action = ok();
    await save(withTick({}, "noah", "t1", false), action);
    expect(sent(action)).toEqual([
      {
        orgSlug: "x",
        locationId: "lodge",
        membershipId: "noah",
        treatments: [],
        fields: ["locationId", "membershipId", "orgSlug"],
      },
    ]);
  });

  it("never sends a person nobody changed, or one ticked and unticked again", async () => {
    const action = ok();
    const ticks = withTick(withTick({}, "noah", "t2", true), "noah", "t2", false);
    expect(changedPeople(people, treatments, ticks)).toEqual([]);
    const { result } = await save(ticks, action);
    expect(action).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: "success", message: "Nothing was changed." });
  });

  it("keeps a colleague's newer change to a box this person did not touch", () => {
    const ticks = withTick({}, "noah", "t2", true);
    const fresh = { id: "noah", name: "Noah", linked: ["t1", "t3"] };
    expect([...ticked(fresh, ticks)].sort()).toEqual(["t1", "t2", "t3"]);
  });

  it("says who was not saved, and still saves the others", async () => {
    const action = vi.fn(async (_: ActionResult, fd: FormData): Promise<ActionResult> =>
      fd.get("membershipId") === "isla"
        ? { status: "error", message: "Not allowed" }
        : { status: "success", message: "Saved" },
    );
    const ticks = withTick(withTick({}, "isla", "t3", true), "noah", "t3", true);
    const { result, saved } = await save(ticks, action as never);
    expect(saved).toEqual(["noah"]);
    expect(result).toMatchObject({ status: "error", message: "Isla: Not allowed" });
  });
});
