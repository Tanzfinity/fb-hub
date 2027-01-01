import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { figureStates, noFigures, type SiteFigures } from "../figures";

const say = (namespace: string) =>
  createTranslator({ locale: "en-GB", messages, namespace: namespace as "performance" });
vi.mock("next-intl", async (orig) => ({
  ...(await orig<object>()),
  useTranslations: (n: string) => say(n),
}));
vi.mock("next-intl/server", () => ({ getTranslations: async (n: string) => say(n) }));
const { PerformanceBlock } = await import("./performance-block");

const site = (over: Partial<SiteFigures> = {}): SiteFigures => ({
  locationId: "a",
  name: "A",
  takings: 100000,
  labour: 30000,
  labourPct: 30,
  labourUncosted: 0,
  sickDays: 2,
  sicknessCost: 5000,
  waste: 1000,
  wasteUncosted: 0,
  wasteTop: [],
  complaints: 1,
  checksDue: 10,
  checksMissed: 1,
  ...over,
});
/** What the database answers for a year before the business used the app. */
const empty = site({
  takings: 0,
  labour: 0,
  labourPct: null,
  sickDays: 0,
  sicknessCost: 0,
  waste: 0,
  complaints: 0,
  checksDue: 0,
  checksMissed: 0,
});
const states = figureStates({
  can: () => true,
  module: () => true,
  orgModule: () => true,
  aal2: true,
});
const html = async (lastYear: SiteFigures | null) =>
  renderToStaticMarkup(
    await PerformanceBlock({
      title: "House",
      tone: "peach",
      headingId: "h",
      current: site(),
      previous: site(),
      lastYear,
      states,
      links: {},
    }),
  );

describe("the Performance summary beside last year", () => {
  it("says there are no figures, in place of £0.00 and a red change", async () => {
    const page = await html(empty);
    expect(page).toContain("No figures last year");
    expect(page).not.toContain("£0.00");
    expect(page).not.toContain("up from none");
    expect(page).not.toContain("vs last year");
  });

  it("still compares a year that has figures, a real £0.00 too", async () => {
    const page = await html(site({ waste: 0 }));
    expect(page).not.toContain("No figures last year");
    expect(page).toContain("£0.00");
    expect(page).toContain("vs last year");
  });

  it("knows a period with nothing recorded", () => {
    expect(noFigures(empty)).toBe(true);
    // Checks were due and all done: the app was in use.
    expect(noFigures({ ...empty, checksDue: 4 })).toBe(false);
  });
});
