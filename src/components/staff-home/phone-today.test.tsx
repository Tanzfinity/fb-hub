import type { ReactNode } from "react";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";
import messages from "@/messages/en-GB.json";
import { drawn } from "@/test/drawn";

/** The staff's cards on a phone, with each read answered by the test. */
const h = vi.hoisted(() => ({
  shift: null as unknown,
  todo: null as unknown,
  briefings: null as unknown,
}));
vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
}));
vi.mock("@/components/app-shell/workspace-menus", () => ({ loadMenus: async () => ({}) }));
vi.mock("@/components/help/page-help", () => ({ PageHelp: () => null }));
vi.mock("./reads", () => ({
  readTodayShift: async () => h.shift,
  readToDo: async () => h.todo,
  readBriefings: async () => h.briefings,
}));
const { StaffPhoneDay } = await import("./phone-today");

const ws = {
  organisation: { slug: "x" },
  enabledModules: new Set(["daily_operations", "tasks"]),
} as unknown as Workspace;
const s = { id: "s", starts_at: "2026-12-27T15:00:00Z", ends_at: "2026-12-27T23:00:00Z" };
const draw = async (key: "today_shift" | "to_do" | "briefings") =>
  (await drawn(<StaffPhoneDay ws={ws} shown={[key, "waiting"]} />)) as string;

beforeEach(() => Object.assign(h, { shift: null, todo: null, briefings: null }));

describe("the shift card", () => {
  const clock = { state: "out", configured: true, method: "qr" };
  it("shows the times and Clock in", async () => {
    h.shift = { view: { today: [s], next: null }, clock };
    const html = await draw("today_shift");
    expect(html).toContain("15:00–23:00");
    expect(html).toMatch(/<a[^>]*href="\/app\/x\/clock"[^>]*>Clock in<\/a>/);
    expect(html).not.toContain("Use the tablet");
  });
  it("has no clock where clocking is not set up, and opens the shifts", async () => {
    h.shift = { view: { today: [s], next: null }, clock: null };
    const html = await draw("today_shift");
    expect(html).not.toContain("/clock");
    expect(html).toContain('href="/app/x/rota/me"');
  });
  it("says when clocking is on the property's tablet, and since when they are in", async () => {
    const since = { state: "in", method: "kiosk", clock_in_at: "2026-12-27T06:48:00Z" };
    h.shift = { view: { today: [s], next: null }, clock: { ...clock, ...since } };
    const html = await draw("today_shift");
    expect(html).toContain("Clocked in since 06:48");
    expect(html).toContain("Use the tablet at your property");
    expect(html).toContain("Clock out or break");
  });
  it("says there is no shift today, with the next one", async () => {
    h.shift = { view: { today: [], next: s }, clock: null };
    const html = await draw("today_shift");
    expect(html).toContain("not on the rota today");
    expect(html).toContain("Next shift: 27/12/2026 15:00–23:00");
  });
});

describe("a card that could not be read", () => {
  it.each(["today_shift", "to_do", "briefings"] as const)(
    "%s says so and offers another try, never nothing to do",
    async (key) => {
      const html = await draw(key);
      expect(html).toContain("be loaded just now");
      expect(html).toMatch(/<a href="\/app\/x"[^>]*>Try again<\/a>/);
      expect(html).not.toMatch(/Nothing to do|No briefing|not on the rota/);
    },
  );
});

it("a briefing to confirm opens itself", async () => {
  h.briefings = { todays: [{ id: "b", title: "New menu", requires_ack: true }], acked: new Map() };
  const html = await draw("briefings");
  expect(html).toContain('href="/app/x/briefings/b"');
  expect(html).toContain("1 to acknowledge");
});

it("draws nothing when the person hid all three cards", async () => {
  expect(await drawn((<StaffPhoneDay ws={ws} shown={["waiting"]} />) as ReactNode)).toBe("");
});
