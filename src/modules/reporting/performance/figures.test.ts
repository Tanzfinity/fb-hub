import { describe, expect, it } from "vitest";
import {
  cardMeasures,
  figureStates,
  summariseBusiness,
  toSiteFigures,
  type SiteFigures,
} from "./figures";

const site = (over: Partial<SiteFigures>): SiteFigures => ({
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
  wasteTop: [{ name: "Salmon", pence: 600, quantity: 2 }],
  complaints: 1,
  checksDue: 10,
  checksMissed: 1,
  ...over,
});

describe("performance figures", () => {
  it("reads a database row, keeping unknown figures as null", () => {
    const f = toSiteFigures(
      {
        location_id: "a",
        takings_pence: 200000,
        labour_pence: 50000,
        labour_uncosted: 1,
        sick_days: 3,
        sickness_pence: null,
        waste_pence: null,
        waste_uncosted: null,
        waste_top: null,
        complaints: 0,
        checks_due: 4,
        checks_missed: 0,
        recovery_pence: null,
      },
      "Site A",
    );
    expect(f).toMatchObject({
      name: "Site A",
      labourPct: 25,
      sicknessCost: null,
      waste: null,
      wasteTop: [],
    });
  });

  it("adds sites into a business total", () => {
    const total = summariseBusiness([
      site({}),
      site({
        locationId: "b",
        takings: 50000,
        labour: 20000,
        wasteTop: [
          { name: "Salmon", pence: 300, quantity: 1 },
          { name: "Bread", pence: 50, quantity: 4 },
          { name: "Milk", pence: 80, quantity: 2 },
          { name: "Eggs", pence: 20, quantity: 6 },
        ],
      }),
    ]);
    expect(total).toMatchObject({
      locationId: "total",
      takings: 150000,
      labour: 50000,
      labourPct: 33.3,
      sickDays: 4,
      complaints: 2,
      checksDue: 20,
      checksMissed: 2,
    });
    expect(total.wasteTop.map((w) => `${w.name} ${w.pence}`)).toEqual([
      "Salmon 900",
      "Milk 80",
      "Bread 50",
    ]);
  });

  it("keeps a figure unknown when no site has it", () => {
    const total = summariseBusiness([
      site({ labour: null, labourPct: null }),
      site({ labour: null }),
    ]);
    expect(total.labour).toBeNull();
    expect(total.labourPct).toBeNull();
    expect(summariseBusiness([]).takings).toBeNull();
  });
});

describe("which figures a person sees", () => {
  const states = (perms: string[], mods: string[], aal2 = true) =>
    figureStates({
      can: (k) => perms.includes(k),
      module: (k) => mods.includes(k),
      orgModule: (k) => mods.includes(k),
      aal2,
    });

  it("asks for two-step sign-in before showing pay figures", () => {
    const s = states(["pay.manage", "takings.manage"], ["rota", "time_attendance"], false);
    expect(s.labour).toBe("verify");
    expect(s.labourPct).toBe("verify");
    expect(s.sicknessCost).toBe("verify");
  });

  it("hides pay figures without pay access and notes modules that are off", () => {
    const s = states(["rota.manage", "stock.manage"], ["rota"]);
    expect(s.labour).toBe("hidden");
    expect(s.sicknessCost).toBe("hidden");
    expect(s.sickDays).toBe("shown");
    expect(s.waste).toBe("off");
    expect(s.complaints).toBe("off");
    expect(s.checksMissed).toBe("off");
  });

  it("shows everything to an owner with two-step sign-in", () => {
    const s = states(
      ["pay.manage", "takings.manage", "rota.manage", "stock.manage"],
      ["rota", "time_attendance", "stock", "incidents", "daily_operations"],
    );
    expect(Object.values(s).every((v) => v === "shown")).toBe(true);
  });
});

describe("cardMeasures: the Overview card's five figures", () => {
  const all = {
    labourPct: "shown",
    labour: "shown",
    sickDays: "shown",
    sicknessCost: "shown",
    waste: "shown",
    complaints: "shown",
    checksMissed: "shown",
  } as const;

  it("lists labour %, sick days, waste, complaints and missed checks, in that order", () => {
    expect(cardMeasures(all).map((m) => m.key)).toEqual([
      "labourPct",
      "sickDays",
      "waste",
      "complaints",
      "checksMissed",
    ]);
  });

  it("leaves out figures the person may not see, keeps those that need a step first", () => {
    const keys = cardMeasures({ ...all, waste: "hidden", labourPct: "verify" }).map((m) => m.key);
    expect(keys).toEqual(["labourPct", "sickDays", "complaints", "checksMissed"]);
  });
});
