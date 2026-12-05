import { describe, expect, it } from "vitest";
import { modulesSetupStep } from "./setup-steps";

describe("modulesSetupStep", () => {
  it("asks for a plan while nothing is granted", () => {
    expect(modulesSetupStep({ granted: 0, enabled: 0 })).toEqual({
      label: "setupPlan",
      done: false,
    });
  });
  it("asks to choose modules once some are granted but none are on", () => {
    expect(modulesSetupStep({ granted: 3, enabled: 0 })).toEqual({
      label: "setupModules",
      done: false,
    });
  });
  it("is done once any module is on", () => {
    expect(modulesSetupStep({ granted: 3, enabled: 1 })).toEqual({
      label: "setupModules",
      done: true,
    });
  });
});
