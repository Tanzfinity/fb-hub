import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { HEADER_AREA_COLOURS } from "@/components/app-shell/header-areas";
import type { AreaFigure } from "../areas/_areas/figures";
import {
  areaLines,
  onRenderSources,
  YourAreasList,
  type AreaCardData,
  type AreaLineLabels,
} from "./your-areas";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));

const labels: AreaLineLabels = {
  line: "{label}: {value}",
  ofTotal: "{done} of {total}",
  noData: "No data",
  unavailable: "Unavailable",
  chooseProperty: "Choose one property",
  names: { checksDone: "Checks done", approvals: "Decisions waiting", covers: "Covers" },
};

const card = (over: Partial<AreaCardData>): AreaCardData => ({
  key: "operations",
  label: "Operations",
  href: "/app/x/areas/operations",
  icon: "operations",
  lines: ["Checks done: 3 of 8"],
  ...over,
});

describe("YourAreasList", () => {
  it("shows one card per header area the person can see, each linking to its dashboard", () => {
    const html = renderToStaticMarkup(
      <YourAreasList
        title="Your areas"
        hint="Open an area to see its own dashboard"
        noData="No data"
        open="Open dashboard"
        areas={[
          card({}),
          card({ key: "people", label: "People", href: "/app/x/areas/people", icon: "people" }),
        ]}
      />,
    );
    expect(html.match(/data-area-card=/g)).toHaveLength(2);
    expect(html).toContain('href="/app/x/areas/operations"');
    expect(html).toContain('href="/app/x/areas/people"');
    expect(html).toContain("Your areas");
  });

  it("uses one calm blue accent; an area colour appears only as a disc", () => {
    const html = renderToStaticMarkup(
      <YourAreasList
        title="Your areas"
        hint=""
        noData="No data"
        open="Open dashboard"
        areas={[card({})]}
      />,
    );
    const colour = HEADER_AREA_COLOURS.operations.disc;
    expect(html.split(colour)).toHaveLength(2);
    expect(html).toMatch(new RegExp(`data-area-disc[^>]*${colour}`));
  });

  it("draws each area as a feature card: strips 1–4 in turn, gradient icon disc and title, Open dashboard", () => {
    const keys = ["briefing", "operations", "fnb", "people", "safety"] as const;
    const html = renderToStaticMarkup(
      <YourAreasList
        title="Your areas"
        hint=""
        noData="No data"
        open="Open dashboard"
        areas={keys.map((key) => card({ key, label: key, href: `/app/x/areas/${key}` }))}
      />,
    );
    expect([...html.matchAll(/data-strip="(\d)"/g)].map((m) => m[1])).toEqual([
      "1",
      "2",
      "3",
      "4",
      "1",
    ]);
    expect(html).toContain("bg-(image:--icon-disc)");
    expect(html).toContain("bg-(image:--gradient-word)");
    expect(html.match(/Open dashboard/g)).toHaveLength(5);
  });

  it("an area with no figures says No data", () => {
    const html = renderToStaticMarkup(
      <YourAreasList
        title="Your areas"
        hint=""
        noData="No data"
        open="Open dashboard"
        areas={[card({ key: "briefing", label: "Briefing", lines: [] })]}
      />,
    );
    expect(html).toContain("No data");
  });

  it("is hidden on phones, which have the area tiles", () => {
    const html = renderToStaticMarkup(
      <YourAreasList
        title="Your areas"
        hint=""
        noData="No data"
        open="Open dashboard"
        areas={[card({})]}
      />,
    );
    expect(html).toMatch(/^<section[^>]*max-md:hidden/);
  });

  it("draws nothing when the person can see no area", () => {
    expect(
      renderToStaticMarkup(
        <YourAreasList title="t" hint="" noData="No data" open="Open dashboard" areas={[]} />,
      ),
    ).toBe("");
  });
});

describe("areaLines", () => {
  const fig = (f: Partial<AreaFigure>): AreaFigure => ({
    key: "checksDone",
    value: null,
    missing: null,
    href: null,
    ...f,
  });

  it("gives at most two figure lines with their words", () => {
    expect(
      areaLines(
        [
          fig({ value: { done: 3, total: 8 } }),
          fig({ key: "approvals", value: 15 }),
          fig({ key: "covers", value: 114 }),
        ],
        labels,
      ),
    ).toEqual(["Checks done: 3 of 8", "Decisions waiting: 15"]);
  });

  it("a missing figure shows No data, never 0", () => {
    expect(areaLines([fig({ missing: "noData" })], labels)).toEqual(["Checks done: No data"]);
  });

  it("a failed read says Unavailable", () => {
    expect(areaLines([fig({ missing: "unavailable" })], labels)).toEqual([
      "Checks done: Unavailable",
    ]);
  });
});

describe("onRenderSources", () => {
  it("keeps only figures the Overview already reads when it draws (no new queries)", () => {
    expect(
      onRenderSources([
        "checks",
        "foodSafety",
        "allergens",
        "forecasts",
        "events",
        "shifts",
        "labour",
        "approvals",
      ]),
    ).toEqual(["checks", "forecasts", "events", "shifts", "labour", "approvals"]);
  });
});
