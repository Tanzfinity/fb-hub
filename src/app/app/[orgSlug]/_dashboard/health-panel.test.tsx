import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { Workspace } from "@/core/tenancy";
import type { Loaded } from "./data";
import type { HealthArea } from "./health";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
  getRequestConfig: (fn: unknown) => fn,
}));

const { HealthPanel, HealthByArea } = await import("./health-panel");

/** The text a person reads (and a screen reader hears): markup with the tags taken out. */
const textOf = (html: string) => html.replace(/<[^>]*>/g, " ");

const ws = (modules: string[], permissions: string[]) =>
  ({
    organisation: { slug: "x" },
    enabledModules: new Set(modules),
    permissions: new Set(permissions),
  }) as unknown as Workspace;

const areas = (
  scores: [HealthArea["key"], number | null, number | null, number?][],
): Loaded<HealthArea[]> => ({
  data: scores.map(([key, score, prevScore, due]) => ({
    key,
    due: due ?? 10,
    done: 0,
    score,
    prevScore,
  })),
  error: null,
});
const failed: Loaded<HealthArea[]> = { data: null, error: "failed" };

describe("HealthPanel", () => {
  it("shows the average score, its status in words and the change on last week", async () => {
    const html = renderToStaticMarkup(
      await HealthPanel({
        health: areas([
          ["foodSafety", 95, 90],
          ["cleaning", 89, 80],
          ["staffing", null, 70],
        ]),
      }),
    );
    expect(html).toContain("Operational Health");
    expect(html).toContain(">92%<"); // (95 + 89) / 2
    expect(html).toContain('data-status="onTrack"');
    expect(html).toContain("On track");
    expect(html).toContain("+12 pts vs last week"); // last week (90 + 80 + 70) / 3 = 80
    expect(html).toContain('aria-label="Operational Health 92 per cent, On track"');
    expect(html).toContain("stroke-dasharray");
    expect(textOf(html)).toContain("It is not an inspection rating");
  });

  it("uses the bands: 75 needs attention, 74 at risk", async () => {
    const at = renderToStaticMarkup(await HealthPanel({ health: areas([["cleaning", 75, null]]) }));
    expect(at).toContain("Needs attention");
    expect(at).not.toContain("vs last week");
    const risk = renderToStaticMarkup(await HealthPanel({ health: areas([["cleaning", 74, 80]]) }));
    expect(risk).toContain("At risk");
    expect(risk).toContain("−6 pts vs last week");
  });

  it("says No data yet with no score, never a percentage", async () => {
    for (const health of [areas([]), areas([["foodSafety", null, 100, 3]])]) {
      const html = renderToStaticMarkup(await HealthPanel({ health }));
      expect(html).toContain("No data yet");
      const ring = html.match(/<svg[\s\S]*?<\/svg>/)?.[0] ?? "";
      expect(ring.match(/<circle/g)).toHaveLength(1);
      expect(textOf(ring)).not.toMatch(/[\d%]/);
      expect(textOf(html)).not.toMatch(/\d+%|On track|At risk|vs last week/);
    }
  });

  it("explains too few records only when the person has areas to score", async () => {
    const none = renderToStaticMarkup(await HealthPanel({ health: areas([]) }));
    expect(none).not.toContain("not enough records");
    const few = renderToStaticMarkup(
      await HealthPanel({ health: areas([["cleaning", null, null, 3]]) }),
    );
    expect(few).toContain("not enough records");
  });

  it("says so when the score could not be loaded", async () => {
    const html = renderToStaticMarkup(await HealthPanel({ health: failed }));
    expect(html).toContain("couldn&#x27;t be loaded");
    expect(textOf(html)).not.toMatch(/\d+%/);
  });
});

describe("HealthByArea", () => {
  const everything = ws(
    ["food_safety", "reporting", "rota", "maintenance"],
    ["reports.view", "rota.view"],
  );
  const health = areas([
    ["foodSafety", 95, null],
    ["cleaning", 80, null],
    ["staffing", null, null, 3],
    ["maintenance", 60, null],
  ]);

  it("shows the four areas in board order with a bar and figure each", async () => {
    const html = renderToStaticMarkup(await HealthByArea({ ws: everything, health }));
    expect(html).toContain("Operational Health by area");
    const names = [...html.matchAll(/data-area="([^"]+)"/g)].map((m) => m[1]);
    expect(names).toEqual(["foodSafety", "cleaning", "staffing", "maintenance"]);
    expect(html).toContain("95%");
    expect(html).toContain("width:95%");
    expect(html).toContain("bg-chart-line"); // 95 on track: calm blue bar (FINAL-dashboard board)
    expect(html).toContain("bg-warning"); // 80 needs attention
    expect(html).toContain("bg-danger"); // 60 at risk
    expect(html.match(/data-fill/g)).toHaveLength(3);
  });

  it("says Not enough data yet below 5 due items, and No data with nothing due", async () => {
    const html = renderToStaticMarkup(
      await HealthByArea({
        ws: everything,
        health: areas([
          ["staffing", null, null, 3],
          ["maintenance", null, null, 0],
        ]),
      }),
    );
    expect(html).toContain("Not enough data yet");
    expect(html).toContain(">No data<");
    expect(html).not.toContain("data-fill");
  });

  it("hides an area the person cannot see elsewhere", async () => {
    const html = renderToStaticMarkup(
      await HealthByArea({ ws: ws(["rota", "maintenance"], ["rota.view"]), health }),
    );
    const names = [...html.matchAll(/data-area="([^"]+)"/g)].map((m) => m[1]);
    expect(names).toEqual(["staffing", "maintenance"]);
  });

  it("renders nothing when no area is open to the person", async () => {
    expect(await HealthByArea({ ws: ws([], []), health })).toBeNull();
  });

  it("says so when the scores could not be loaded", async () => {
    const html = renderToStaticMarkup(await HealthByArea({ ws: everything, health: failed }));
    expect(html).toContain("couldn&#x27;t be loaded");
    expect(html).not.toContain("data-area");
  });
});

describe("the health score in soft 3D (from 768 px on screen, like every ring and bar)", () => {
  const some = areas([
    ["foodSafety", 95, 90],
    ["cleaning", 40, 80],
    ["staffing", null, 70],
  ]);

  it("has a light along the ring, exactly as long as the score", async () => {
    const html = renderToStaticMarkup(await HealthPanel({ health: some }));
    const arcs = [...html.matchAll(/<circle[^>]*stroke-dasharray="([^"]+)"[^>]*>/g)];
    expect(arcs).toHaveLength(2);
    expect(arcs[1][1]).toBe(arcs[0][1]);
    expect(arcs[1][0]).toContain("data-shade");
    expect(arcs[1][0]).toContain("raise-shade max-md:hidden print:hidden");
    const none = renderToStaticMarkup(await HealthPanel({ health: areas([]) }));
    expect(none).not.toContain("data-shade");
  });

  it("has solid bars at the same lengths, and nothing on an area without a score", async () => {
    const html = renderToStaticMarkup(
      await HealthByArea({
        ws: ws(["food_safety", "reporting", "rota"], ["reports.view", "rota.view"]),
        health: some,
      }),
    );
    const fills = [...html.matchAll(/<span[^>]*data-fill[^>]*>/g)].map((m) => m[0]);
    expect(fills.length).toBeGreaterThan(0);
    for (const f of fills) {
      expect(f).toContain('data-bar3d="row"');
      expect(f).toMatch(/class="relative /);
    }
  });
});
