import { readFileSync } from "node:fs";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { RotaShift } from "../data";

/** The day view's bars and the lift while dragging (owner, 27/12/2026). */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../board-actions", () => ({ reviewRotaChanges: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));

const { DayView } = await import("./day-view");

const shift = (over: Partial<RotaShift> = {}) =>
  ({
    id: "s1",
    location_id: "l1",
    membership_id: "p1",
    department_id: "d1",
    starts_at: "2026-12-21T09:00:00Z",
    ends_at: "2026-12-21T17:00:00Z",
    break_minutes: 30,
    role_label: "Bartender",
    notes: null,
    status: "published",
    break_start: null,
    is_training: false,
    changed_since_publish: false,
    required_skill_id: null,
    ...over,
  }) as RotaShift;
const bar = async (over: Partial<RotaShift> = {}, warnings: Record<string, string[]> = {}) => {
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {await DayView({
        day: "2026-12-21",
        shifts: [shift(over)],
        names: new Map([["p1", "Maya Ali"]]),
        departments: [{ id: "d1", name: "Bar", colour: "violet" }],
        onLeave: [],
        unavailable: [],
        shiftHref: (id) => `/s/${id}`,
        warnings,
      })}
    </NextIntlClientProvider>,
  );
  const a = /<a[^>]*href="\/s\/s1"[^>]*>[\s\S]*?<\/a>/.exec(html)![0];
  return { html, a, classes: /class="([^"]*)"/.exec(a)![1].split(" ") };
};

describe("a shift on the day view", () => {
  it("is a solid block in its department's colour, in the same place", async () => {
    const { a, classes } = await bar();
    expect(classes).toEqual(expect.arrayContaining(["block-3d", "dept-violet", "dept-tint"]));
    // 09:00 to 17:00 on a track of 07:00 to 23:00.
    expect(a).toContain('style="left:12.5%;width:calc(62.5% - 12.5%)"');
    expect(a).toContain("7h 30m + 30m break · Bartender · Bar");
  });
  it("with a warning keeps its colour, and has the ring, the marked triangle and the words", async () => {
    const { a, classes } = await bar({}, { s1: ["Under 11 hours' rest"] });
    expect(classes).toEqual(
      expect.arrayContaining(["block-3d", "dept-violet", "block-3d-changed", "border-warning"]),
    );
    expect(a).toMatch(/<svg[^>]*class="[^"]*\bblock-mark\b[^"]*\bprint:hidden\b/);
    expect(a).toContain("Under 11 hours");
    expect((await bar()).a).not.toContain("<svg");
  });
  it("a draft is dashed and says so", async () => {
    const { a, classes } = await bar({ status: "draft" });
    expect(classes).toEqual(expect.arrayContaining(["block-3d-draft", "border-dashed"]));
    expect(a).toMatch(/Bar · draft</);
  });
  it("the page's boxes stay flat, as in the approved picture", async () => {
    expect((await bar()).html).not.toContain("data-raised");
    expect(readFileSync("src/modules/rota/components/staffing-chart.tsx", "utf8")).toContain(
      '<Card raised={false} className="rota-shape">',
    );
  });
});

describe("a shift being moved", () => {
  const board = readFileSync("src/modules/rota/components/rota-board.tsx", "utf8");
  const timeline = readFileSync("src/modules/rota/components/day-timeline.tsx", "utf8");
  const css = readFileSync("src/app/raised.css", "utf8");
  it("week: a lifted copy follows the pointer, only from 768 px and with movement allowed", () => {
    expect(board).toMatch(
      /ref=\{liftRef\}[\s\S]{0,60}aria-hidden[\s\S]{0,200}md:motion-safe:block/,
    );
    expect(board).toContain('classList.add("block-3d-lifted")');
  });
  it("week: the old place is dashed for a move, and stays whole for a copy", () => {
    expect(board).toMatch(/dataset\.dragging = d\.copy \? "copy" : "move"/);
    expect(css).toMatch(/\.rota-chip\[data-dragging="move"\] \.block-3d/);
  });
  it("day: the bar lifts and leaves a dashed place", () => {
    expect(timeline).toMatch(/offset && "[^"]*block-3d-lifted/);
    expect(timeline).toMatch(/offset \? \(\s*<span[\s\S]{0,60}aria-hidden[\s\S]{0,160}block-place/);
  });
});
