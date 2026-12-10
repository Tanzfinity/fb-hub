import { describe, expect, it } from "vitest";
import { isWideRoute } from "./wide-routes";

const base = "/app/oakmere";

describe("isWideRoute", () => {
  it.each([
    "/rota",
    "/rota/range",
    "/rota/timesheets",
    "/allergens/chart",
    "/reports",
    "/reports/summary",
    "/reports/timesheets",
    "/staff/reports",
  ])("%s uses the full width", (path) => {
    expect(isWideRoute(`${base}${path}`)).toBe(true);
  });

  it("treats a trailing slash like the page itself", () => {
    expect(isWideRoute(`${base}/rota/`)).toBe(true);
  });

  it.each([
    "",
    "/settings",
    "/settings/locations",
    "/rota/planning",
    "/rota/week-plan",
    "/rota/leave",
    "/rota/me",
    "/rota/shifts/1",
    "/allergens",
    "/allergens/dishes",
    "/tasks",
    "/briefings/new",
    "/reportsx",
  ])("%s keeps the 1280 px cap", (path) => {
    expect(isWideRoute(`${base}${path}`)).toBe(false);
  });

  it("is false outside the workspace", () => {
    expect(isWideRoute("/account/security")).toBe(false);
    expect(isWideRoute("/rota")).toBe(false);
    expect(isWideRoute(null)).toBe(false);
  });
});
