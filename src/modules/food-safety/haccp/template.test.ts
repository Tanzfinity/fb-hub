import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { NATIONS } from "./nation";
import { cateringTemplate, translateDraft, type HaccpDraft } from "./template";

/** The real en-GB foodSafety messages, so every key the template uses must exist. */
function t(key: string): string {
  let node: unknown = (messages as Record<string, unknown>).foodSafety;
  for (const part of key.split(".")) node = (node as Record<string, unknown> | undefined)?.[part];
  if (typeof node !== "string") throw new Error(`Missing foodSafety message: ${key}`);
  return node;
}

const draft = (nation: (typeof NATIONS)[number]): HaccpDraft =>
  translateDraft(cateringTemplate(nation), t);
const step = (d: HaccpDraft, name: string) => d.steps.find((s) => s.name === name)!;

const ORDER = [
  "Delivery",
  "Chilled storage",
  "Frozen storage",
  "Dry storage",
  "Preparation",
  "Cooking",
  "Cooling",
  "Reheating",
  "Hot holding",
  "Chilled display",
  "Serving",
];

describe("cateringTemplate", () => {
  it("every nation has the 11 catering steps in order, all text from the messages file", () => {
    for (const nation of NATIONS) {
      expect(
        draft(nation).steps.map((s) => s.name),
        nation,
      ).toEqual(ORDER);
    }
  });

  it("Scotland reheats to 82 °C; England has no 82 °C step and reheats to 70 °C", () => {
    expect(step(draft("scotland"), "Reheating").ccp?.limit_value).toBe(82);
    const england = draft("england");
    expect(england.steps.some((s) => s.ccp?.limit_value === 82)).toBe(false);
    expect(step(england, "Reheating").ccp?.limit_value).toBe(70);
  });

  it("cooking: 70 °C for 2 minutes in England, Wales and NI; 75 °C in Scotland (CookSafe)", () => {
    for (const n of ["england", "wales", "northern_ireland"] as const) {
      expect(step(draft(n), "Cooking").ccp?.limit_value, n).toBe(70);
    }
    expect(step(draft("scotland"), "Cooking").ccp?.limit_value).toBe(75);
  });

  it("hot holding is 63 °C everywhere", () => {
    for (const n of NATIONS) {
      expect(step(draft(n), "Hot holding").ccp).toMatchObject({
        limit_value: 63,
        limit_unit: "°C",
      });
    }
  });

  it("chilled storage is 8 °C in England, Wales and NI; Scotland uses the cool-place wording", () => {
    for (const n of ["england", "wales", "northern_ireland"] as const) {
      expect(step(draft(n), "Chilled storage").ccp?.limit_value, n).toBe(8);
    }
    const scot = step(draft("scotland"), "Chilled storage").ccp!;
    expect(scot.limit_value).toBeNull();
    expect(scot.critical_limit).toMatch(/refrigerator|cool/i);
  });

  it("the guide follows the nation: SFBB, Safe Catering in NI, CookSafe in Scotland", () => {
    expect(draft("england").guide).toBe("sfbb");
    expect(draft("wales").guide).toBe("sfbb");
    expect(draft("northern_ireland").guide).toBe("safe_catering");
    expect(draft("scotland").guide).toBe("cooksafe");
  });

  it("fits the database's draft limits and leaves the person to confirm prerequisites", () => {
    for (const n of NATIONS) {
      const d = draft(n);
      expect(d.steps.length).toBeLessThanOrEqual(40);
      for (const s of d.steps) {
        expect(s.name.length).toBeGreaterThan(0);
        expect(s.name.length).toBeLessThanOrEqual(120);
        expect(s.description.length).toBeLessThanOrEqual(1000);
        expect(s.hazards.length).toBeLessThanOrEqual(20);
        for (const h of s.hazards) {
          expect(h.description.length).toBeLessThanOrEqual(500);
          expect(h.control.length).toBeLessThanOrEqual(500);
        }
        if (s.ccp) {
          expect(s.ccp.critical_limit.length).toBeLessThanOrEqual(300);
          expect(s.ccp.links.length).toBeLessThanOrEqual(10);
        }
      }
      expect(d.prerequisites).toEqual({
        cleaning: false,
        training: false,
        pest_control: "",
        equipment: false,
      });
    }
  });

  it("delivery checks link to the delivery records; equipment links are left for the person", () => {
    const d = draft("england");
    expect(step(d, "Delivery").ccp?.links).toEqual([{ type: "deliveries", id: null }]);
    expect(step(d, "Chilled storage").ccp?.links).toEqual([]);
  });
});
