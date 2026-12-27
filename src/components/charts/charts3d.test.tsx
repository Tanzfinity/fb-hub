import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CashChart } from "@/modules/finance/components/cash-chart";
import { ProfitChanges } from "@/modules/finance/components/dash/profit-changes";
import { TrendChart, type TrendBar } from "@/modules/finance/components/dash/trend-chart";
import type { CashWeek } from "@/modules/finance/cash-flow";
import { DailyChart } from "@/modules/reporting/components/daily-chart";
import { StaffingChart } from "@/modules/rota/components/staffing-chart";
import { BarChart } from "./bar-chart";
import { Gauge } from "./gauge";
import { GroupedBarChart } from "./grouped-bar-chart";
import { LineChart } from "./line-chart";

/*
 * Solid bars (owner, 27/12/2026). The shade is only drawn over a bar: its height and place are the
 * figure's own, and what is not a real amount (a budget, a forecast, guests' money) stays flat.
 */
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
const labels = { toggle: "Table", noData: "No data" };
const solid = (html: string) => [...html.matchAll(/data-bar3d="(\w+)"/g)].map((m) => m[1]);

describe("bars in boxes", () => {
  const month = (key: string, now: number | null, expected = false): TrendBar => ({
    key,
    short: key,
    name: key,
    now,
    plan: 100_00,
    words: "",
    nowWords: "",
    planWords: "",
    expected,
  });
  const say = new Proxy({}, { get: (_t, k) => String(k) }) as never;

  it("EBITDA: up, down, nothing for £0, no data or a month that is not over", () => {
    const html = renderToStaticMarkup(
      <TrendChart
        bars={[
          month("a", 200_00),
          month("b", -100_00),
          month("c", 0),
          month("d", null),
          month("e", 150_00, true),
        ]}
        format={String}
        labels={say}
      />,
    );
    expect(solid(html)).toEqual(["up", "down"]);
    // From -£100 to £200: the first bar is two thirds of the height and starts at £0.
    expect(html).toMatch(
      /data-bar="20000"[^>]*style="bottom:33\.3+\d*%;height:max\(2px, 66\.6+\d*%\)"/,
    );
  });

  it("cash: the business's own money is solid, the guests' part on top is not", () => {
    const week = (start: string, close: number, held: number) =>
      ({ start, close, held }) as unknown as CashWeek;
    const html = renderToStaticMarkup(
      <CashChart
        weeks={[week("2026-12-21", 500_00, 100_00), week("2026-12-28", -200_00, 0)]}
        lowest="2026-12-28"
        minimum={100_00}
        short={String}
        day={String}
        format={String}
        labels={{ words: () => "" } as never}
      />,
    );
    expect(solid(html)).toEqual(["up", "down"]);
    expect(html).toContain("repeating-linear-gradient");
  });

  it("what changed the profit: one row each, none where it is not known", () => {
    const row = (key: string, pence: number | null) => ({ key, name: key, pence, words: "" });
    const html = renderToStaticMarkup(
      <ProfitChanges
        label="x"
        columns={["a", "b"]}
        rows={[row("a", 5), row("b", -5), row("c", null), row("d", 0)]}
      />,
    );
    expect(solid(html)).toEqual(["row", "row"]);
  });

  it("checks each day: height is the share done; nothing due is a flat line", () => {
    const html = renderToStaticMarkup(
      <DailyChart
        days={[
          { date: "2026-12-21", due: 4, completed: 3 },
          { date: "2026-12-22", due: 0, completed: 0 },
          { date: "2026-12-23", due: 4, completed: 0 },
        ]}
        labels={
          {
            chartLabel: String,
            period: String,
            tooltip: () => "",
            date: String,
          } as never
        }
      />,
    );
    expect(solid(html)).toEqual(["up"]);
    expect(html).toContain('style="height:75%"');
  });

  it("staff on duty: solid; the level needed is a line", async () => {
    const html = renderToStaticMarkup(
      await StaffingChart({
        rows: [
          { hour: 9, onDuty: 2, needed: 4 },
          { hour: 10, onDuty: 0, needed: 1 },
        ] as never,
      }),
    );
    expect(solid(html)).toEqual(["up"]);
    expect(html).toContain('style="height:50%"');
  });
});

describe("drawn charts", () => {
  const drawn = (html: string) =>
    [...html.matchAll(/<rect data-bar="true"([^>]*)>/g)].map((m) => m[1]);

  it("a bar's shade lies exactly on the bar, and small or missing ones have none", () => {
    const html = renderToStaticMarkup(
      <BarChart
        data={[
          { label: "Mon", value: 80 },
          { label: "Tue", value: 1 },
          { label: "Wed", value: null },
          { label: "Thu", value: 0 },
        ]}
        max={100}
        ticks={[0, 100]}
        format={String}
        summary="s"
        table={{ caption: "c", columns: ["a", "b"] }}
        labels={labels}
      />,
    );
    expect(html.match(/data-shade/g)).toHaveLength(1);
    const place = /x="[^"]+" y="[^"]+" width="[^"]+" height="[^"]+" rx="5"/;
    const bar = drawn(html)[0].match(place)?.[0];
    expect(bar).toBeTruthy();
    const shade = html.slice(html.indexOf("data-shade"));
    expect(shade).toContain(bar!);
    // Never on a phone or on paper.
    expect(html).toMatch(/data-shade="true"[^>]*class="[^"]*max-md:hidden[^"]*print:hidden/);
  });

  it("several bars a day, and gauges for as long as their figure", () => {
    const grouped = renderToStaticMarkup(
      <GroupedBarChart
        series={[{ key: "o", label: "Occupied", tone: "base" }]}
        data={[{ label: "Mon", values: { o: 30 } }]}
        max={50}
        ticks={[0]}
        format={String}
        summary="s"
        table={{ caption: "c", firstColumn: "Day" }}
        labels={labels}
      />,
    );
    expect(grouped.match(/data-shade/g)).toHaveLength(1);
    const gauge = (value: number | null, shape: "ring" | "semi" | "pill") =>
      renderToStaticMarkup(
        <Gauge value={value} label="l" noDataLabel="n" size={56} shape={shape} />,
      ).match(/data-shade/g)?.length ?? 0;
    expect([gauge(70, "ring"), gauge(70, "semi"), gauge(70, "pill")]).toEqual([1, 1, 7]);
    expect([gauge(null, "ring"), gauge(0, "semi"), gauge(null, "pill")]).toEqual([0, 0, 0]);
  });

  it("lines stay lines", () => {
    expect(LineChart.toString()).not.toMatch(/data-shade|bar3d/);
  });
});
