import { describe, expect, it } from "vitest";
import { recoverySchema } from "./schema";

const base = {
  issueId: "5b1d1f4e-8c1a-4a54-9a43-0f3a8f1b2c3d",
  area: "restaurant",
  cause: "wait_time",
  recovery: ["apology"],
  cost: "",
  outcome: "happy",
};

describe("recoverySchema", () => {
  it("turns pounds into pence", () => {
    expect(recoverySchema.parse({ ...base, cost: "12.50" }).cost).toBe(1250);
    expect(recoverySchema.parse({ ...base, cost: "£5" }).cost).toBe(500);
  });
  it("treats an empty or zero cost as nothing spent", () => {
    expect(recoverySchema.parse(base).cost).toBe(0);
    expect(recoverySchema.parse({ ...base, cost: "0" }).cost).toBe(0);
  });
  it("refuses a negative cost, more than £5,000 or bad pence", () => {
    for (const cost of ["-1", "5000.01", "1.234", "abc"]) {
      expect(recoverySchema.safeParse({ ...base, cost }).success).toBe(false);
    }
    expect(recoverySchema.parse({ ...base, cost: "5000" }).cost).toBe(500000);
  });
  it("needs at least one recovery and known values", () => {
    expect(recoverySchema.safeParse({ ...base, recovery: [] }).success).toBe(false);
    expect(recoverySchema.safeParse({ ...base, recovery: ["hug"] }).success).toBe(false);
    expect(recoverySchema.safeParse({ ...base, area: "garden" }).success).toBe(false);
    expect(recoverySchema.safeParse({ ...base, issueId: "x" }).success).toBe(false);
  });
});
