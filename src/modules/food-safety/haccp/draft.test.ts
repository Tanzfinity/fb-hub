import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { NATIONS } from "./nation";
import { moveStep, validateDraft } from "./draft";
import { cateringTemplate, translateDraft, type HaccpDraft } from "./template";

/** Resolves keys relative to foodSafety, as the app's translator does. */
const t = (key: string) => {
  const value = key
    .split(".")
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      messages.foodSafety,
    );
  if (typeof value !== "string") throw new Error(`missing message foodSafety.${key}`);
  return value;
};

const draft = (): HaccpDraft => translateDraft(cateringTemplate("england"), t);

describe("validateDraft", () => {
  it("needs at least one step", () => {
    const result = validateDraft({ ...draft(), steps: [] });
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.errors).toContainEqual({ path: "steps", key: "haccp.errors.noSteps" });
  });

  it("points at a critical control point with no critical limit", () => {
    const d = draft();
    const i = d.steps.findIndex((s) => s.ccp);
    d.steps[i] = { ...d.steps[i], ccp: { ...d.steps[i].ccp!, critical_limit: "  " } };
    const result = validateDraft(d);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContainEqual({
        path: `steps.${i}.ccp.critical_limit`,
        key: "haccp.errors.required",
      });
    }
  });

  it("checks every required CCP field and step names", () => {
    const d = draft();
    d.steps[0] = {
      ...d.steps[0],
      name: "",
      ccp: {
        ...d.steps[0].ccp!,
        monitoring: "",
        frequency: "",
        responsible: "",
        corrective_action: "",
      },
    };
    const result = validateDraft(d);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const paths = result.errors.map((e) => e.path);
      expect(paths).toEqual(
        expect.arrayContaining([
          "steps.0.name",
          "steps.0.ccp.monitoring",
          "steps.0.ccp.frequency",
          "steps.0.ccp.responsible",
          "steps.0.ccp.corrective_action",
        ]),
      );
    }
  });

  it("refuses text longer than the database allows", () => {
    const d = draft();
    d.steps[1] = { ...d.steps[1], description: "x".repeat(1001) };
    const result = validateDraft(d);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContainEqual({
        path: "steps.1.description",
        key: "haccp.errors.tooLong",
      });
    }
  });

  it.each(NATIONS)("accepts the %s template as it starts", (nation) => {
    expect(validateDraft(translateDraft(cateringTemplate(nation), t))).toEqual({ ok: true });
  });
});

describe("moveStep", () => {
  it("swaps the order and keeps each step's content", () => {
    const d = draft();
    const [first, second] = [d.steps[0], d.steps[1]];
    const moved = moveStep(d, 0, 1);
    expect(moved.steps[0]).toEqual(second);
    expect(moved.steps[1]).toEqual(first);
    expect(moved.steps).toHaveLength(d.steps.length);
    // The original is untouched.
    expect(d.steps[0]).toEqual(first);
  });

  it("ignores a move past either end", () => {
    const d = draft();
    expect(moveStep(d, 0, -1)).toEqual(d);
    expect(moveStep(d, d.steps.length - 1, d.steps.length)).toEqual(d);
  });
});

describe("draftSaveErrors", () => {
  it("lets an unfinished CCP or an empty plan be saved, but not an unnamed step", async () => {
    const { draftSaveErrors } = await import("./draft");
    const d = draft();
    const i = d.steps.findIndex((s) => s.ccp);
    d.steps[i] = { ...d.steps[i], ccp: { ...d.steps[i].ccp!, monitoring: "" } };
    expect(draftSaveErrors(d)).toEqual([]);
    expect(draftSaveErrors({ ...d, steps: [] })).toEqual([]);
    d.steps[0] = { ...d.steps[0], name: " " };
    expect(draftSaveErrors(d)).toEqual([{ path: "steps.0.name", key: "haccp.errors.required" }]);
  });
});
