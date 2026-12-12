import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));

const {
  PHONE_ORDER,
  SKELETON,
  ORDER_AT,
  PHONE_MAX_CARDS,
  phoneCardsFor,
  phoneOrderClass,
  phoneOrderFor,
} = await import("./layout");

describe("a person's own phone order (customise mode)", () => {
  it("keeps the board's order when they have none", () => {
    expect(phoneOrderClass("health", null)).toBe(PHONE_ORDER.health);
  });

  it("puts the header first, then their cards in their order, unknown ones last", () => {
    const custom = ["calendar", "health"];
    expect(phoneOrderClass("header", custom)).toBe("order-0");
    expect(phoneOrderClass("calendar", custom)).toBe("order-1");
    expect(phoneOrderClass("health", custom)).toBe("order-2");
    expect(phoneOrderClass("more", custom)).toBe(ORDER_AT[ORDER_AT.length - 1]);
  });

  it("has a static class for every card position (Tailwind sees each one)", () => {
    expect(ORDER_AT.length).toBeGreaterThanOrEqual(Object.keys(PHONE_ORDER).length);
  });
});

describe("phoneOrderFor: whose order the phone follows", () => {
  const shown = ["calendar", "health"];
  const tpl = (order?: string[]) => ({ doc: order ? { order } : null });

  it("follows the person's own saved order when they have one, over the template's", () => {
    expect(phoneOrderFor(shown, tpl(["health", "calendar"]), { order: ["calendar"] })).toEqual(
      shown,
    );
  });

  it("follows the template's order when the person has saved nothing", () => {
    expect(phoneOrderFor(shown, tpl(["calendar", "health"]), null)).toEqual(shown);
    expect(phoneOrderFor(shown, tpl(["calendar"]), { order: [], hidden: [] })).toEqual(shown);
  });

  it("keeps the board's phone order when the person only hid cards", () => {
    expect(phoneOrderFor(shown, tpl(["calendar", "health"]), { hidden: ["more"] })).toBeNull();
  });

  it("keeps the board's phone order when nobody set an order", () => {
    expect(phoneOrderFor(shown, tpl(), null)).toBeNull();
    expect(phoneOrderFor(shown, tpl(), { hidden: ["more"] })).toBeNull();
  });
});

/** The cards in phone order (the number in each `order-N`). */
const phoneOrder = () =>
  Object.entries(PHONE_ORDER)
    .sort(([, a], [, b]) => Number(a.replace("order-", "")) - Number(b.replace("order-", "")))
    .map(([key]) => key);

describe("phone order", () => {
  it("follows the phone board: hero, Operational Health, Key Priorities, then the Manager Assistant", () => {
    expect(phoneOrder().slice(0, 4)).toEqual(["header", "health", "priorities", "assistant"]);
  });

  it("gives every card its own place", () => {
    const orders = Object.values(PHONE_ORDER);
    expect(new Set(orders).size).toBe(orders.length);
  });
});

describe("the 'At this property' note (review M3)", () => {
  it("is shown to department-level people only", async () => {
    const { showsPropertyWideNote } = await import("./layout");
    expect(showsPropertyWideNote("department")).toBe(true);
    expect(showsPropertyWideNote("management")).toBe(false);
    expect(showsPropertyWideNote("staff")).toBe(false);
  });

  it("has its en-GB strings", async () => {
    const messages = (await import("@/messages/en-GB.json")).default as unknown as {
      app: { dashboard: { propertyWide?: { title?: string; body?: string } } };
    };
    expect(messages.app.dashboard.propertyWide?.title).toBe("At this property");
    expect(messages.app.dashboard.propertyWide?.body).toMatch(/whole property/);
  });
});

describe("loading placeholders", () => {
  it("keep the phone hero's height (about 250 px) and a short desktop band", () => {
    const header = SKELETON.header.split(" ");
    const phone = header.find((c) => /^h-\[\d+px\]$/.test(c));
    expect(phone).toBeDefined();
    expect(Number(phone!.match(/\d+/)![0])).toBeGreaterThanOrEqual(230);
    expect(header.some((c) => c.startsWith("md:h-"))).toBe(true);
  });
});

describe("phoneCardsFor: the person's short phone list (approved 12/12/2026)", () => {
  const allowed = ["assistant", "health", "priorities", "plan", "calendar", "food_safety", "more"];

  it("defaults to Manager Assistant, Key priorities and Today's plan", () => {
    expect(phoneCardsFor(allowed, null)).toEqual(["assistant", "priorities", "plan"]);
  });

  it("leaves out default cards the person may not see", () => {
    expect(phoneCardsFor(["health", "plan"], null)).toEqual(["plan"]);
  });

  it("follows the person's saved list, in their order", () => {
    expect(phoneCardsFor(allowed, { order: ["calendar", "assistant"] })).toEqual([
      "calendar",
      "assistant",
    ]);
  });

  it("keeps an empty saved list empty (they switched every card off)", () => {
    expect(phoneCardsFor(allowed, { order: [] })).toEqual([]);
  });

  it("drops cards they may no longer see, the header, repeats and unknown keys", () => {
    expect(
      phoneCardsFor(allowed, { order: ["header", "rota_secret", "plan", "plan", "health"] }),
    ).toEqual(["plan", "health"]);
  });

  it(`never shows more than ${PHONE_MAX_CARDS} cards`, () => {
    expect(PHONE_MAX_CARDS).toBe(5);
    expect(phoneCardsFor(allowed, { order: allowed })).toEqual(allowed.slice(0, 5));
  });

  it("ignores a saved document that is not a list", () => {
    expect(phoneCardsFor(allowed, { order: "plan" as unknown as string[] })).toEqual([
      "assistant",
      "priorities",
      "plan",
    ]);
  });
});
