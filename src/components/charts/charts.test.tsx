import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BarChart } from "./bar-chart";
import { Gauge } from "./gauge";
import { GroupedBarChart } from "./grouped-bar-chart";
import { LineChart } from "./line-chart";
import { percentTicks } from "./scale";

const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Today"];
const labels = { toggle: "Show as a table", noData: "No data" };

describe("BarChart", () => {
  const html = renderToStaticMarkup(
    <BarChart
      data={days.map((label, i) => ({
        label,
        value: i === 2 ? null : 80 + i,
        highlight: label === "Today",
      }))}
      max={100}
      ticks={percentTicks}
      format={(n) => `${n}%`}
      summary="Checks done each day over the last 7 days"
      table={{ caption: "Checks done, last 7 days", columns: ["Day", "Done"] }}
      labels={labels}
      period="Last 7 days"
    />,
  );

  it("is an image with a summary, one bar per day with a value and a Today label", () => {
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Checks done each day over the last 7 days"');
    expect(html.match(/data-bar/g)).toHaveLength(6);
    expect(html).toContain(">Today</text>");
  });

  it("uses the tokens checked in contrast.test.ts: striped --chart-line bars, --chart-highlight for today", () => {
    const pattern = /<pattern[^>]*id="([^"]+)"/.exec(html);
    expect(pattern).not.toBeNull();
    expect(html).toContain("fill-chart-line");
    expect(html.match(new RegExp(`fill="url\\(#${pattern![1]}\\)"`, "g"))).toHaveLength(5);
    expect(html.match(/class="fill-chart-highlight"/g)).toHaveLength(1);
  });

  it("draws a pale ghost track behind every day, with or without a value", () => {
    expect(html.match(/data-track/g)).toHaveLength(7);
    expect(html).toMatch(/<rect data-track[^>]*class="fill-chart-track"/);
  });

  it("marks today with a turquoise label and shows the period", () => {
    expect(html).toContain("fill-hero");
    expect(html).toContain("Last 7 days");
  });

  it("shows the period as a pale turquoise pill", () => {
    const pill = html.match(/<p class="([^"]*)">Last 7 days<\/p>/)?.[1].split(" ") ?? [];
    for (const c of ["rounded-full", "bg-tint", "text-tint-foreground"]) expect(pill).toContain(c);
  });

  it("has the figures as a table, with 'No data' rather than 0 for a missing day", () => {
    expect(html).toContain("<details");
    expect(html).toContain("Show as a table</summary>");
    const body = html.slice(html.indexOf("<tbody"), html.indexOf("</tbody>"));
    expect(body.match(/<tr/g)).toHaveLength(7);
    expect(body).toContain("No data");
    expect(body).not.toMatch(/>0%</);
  });
});

describe("LineChart and GroupedBarChart", () => {
  it("draws points for known values and the callout", () => {
    const html = renderToStaticMarkup(
      <LineChart
        data={days.map((label, i) => ({ label, value: i === 3 ? null : 100 + i * 10 }))}
        max={200}
        ticks={[0, 50, 100, 150, 200]}
        format={String}
        summary="Forecast covers"
        table={{ caption: "Covers", columns: ["Day", "Covers"] }}
        labels={labels}
        area
        callout={{ index: 0, text: "100 today" }}
      />,
    );
    expect(html.match(/data-point/g)).toHaveLength(6);
    expect(html).toContain("100 today");
    expect(html).toContain("stroke-chart-line");
  });

  it("draws a dashed limit line with its label", () => {
    const html = renderToStaticMarkup(
      <LineChart
        data={days.map((label) => ({ label, value: 4 }))}
        max={10}
        ticks={[0, 5, 10]}
        format={String}
        summary="Fridge readings"
        table={{ caption: "Readings", columns: ["Day", "°C"] }}
        labels={labels}
        limit={{ value: 8, label: "Limit 8°C" }}
      />,
    );
    expect(html).toMatch(/<line[^>]*data-limit[^>]*stroke-dasharray/);
    expect(html).toContain("Limit 8°C");
  });

  it("gives each chart its own gradient id", () => {
    const one = (
      <LineChart
        data={days.map((label) => ({ label, value: 4 }))}
        max={10}
        ticks={[0, 10]}
        format={String}
        summary="s"
        table={{ caption: "c", columns: ["a", "b"] }}
        labels={labels}
        area
      />
    );
    const html = renderToStaticMarkup(
      <>
        {one}
        {one}
      </>,
    );
    const ids = [...html.matchAll(/<linearGradient[^>]*id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("names every series in text", () => {
    const html = renderToStaticMarkup(
      <GroupedBarChart
        series={[
          { key: "o", label: "Occupied", tone: "base" },
          { key: "a", label: "Arrivals", tone: "accent" },
          { key: "d", label: "Departures", tone: "sea" },
        ]}
        data={days.map((label) => ({ label, values: { o: 30, a: 5, d: 4 } }))}
        max={50}
        ticks={[0, 10, 20, 30, 40, 50]}
        format={String}
        summary="Rooms"
        table={{ caption: "Rooms", firstColumn: "Day" }}
        labels={labels}
      />,
    );
    for (const s of ["Occupied", "Arrivals", "Departures"]) expect(html).toContain(s);
    expect(html.match(/data-bar/g)).toHaveLength(21);
  });
});

describe("Gauge", () => {
  it("shows a dash and says there is no data", () => {
    const html = renderToStaticMarkup(
      <Gauge value={null} label="Checks done" noDataLabel="No data" size={56} />,
    );
    expect(html).toContain("—");
    expect(html).toContain('aria-label="Checks done: No data"');
  });

  it("writes the percentage inside", () => {
    const html = renderToStaticMarkup(
      <Gauge value={92} label="Done on time" noDataLabel="No data" size={200} shape="semi" />,
    );
    expect(html).toContain(">92%</text>");
    expect(html).toContain('aria-label="Done on time: 92%"');
  });
});

describe("LineChart covers tone", () => {
  const html = renderToStaticMarkup(
    <LineChart
      data={days.map((label, i) => ({ label, value: 100 + i }))}
      max={200}
      ticks={[0, 100, 200]}
      format={String}
      summary="Covers"
      table={{ caption: "Covers", columns: ["Day", "Covers"] }}
      labels={labels}
      area
      tone="covers"
    />,
  );

  it("draws the line and its area in the yellow covers colour", () => {
    expect(html).toContain("stroke-chart-covers");
    expect(html).not.toContain("stroke-chart-line");
    expect(html).toContain('stop-color="var(--chart-covers)"');
  });
});

describe("Gauge pill", () => {
  it("fills one segment per 10% and writes the figure as text", () => {
    const html = renderToStaticMarkup(
      <Gauge value={72} label="Done on time" noDataLabel="No data" size={240} shape="pill" />,
    );
    expect(html.match(/data-segment/g)).toHaveLength(10);
    expect(html.match(/data-segment="on"/g)).toHaveLength(7);
    expect(html).toContain("72%");
    expect(html).toContain('aria-label="Done on time: 72%"');
  });

  it("shows no filled segment and a dash with no figure", () => {
    const html = renderToStaticMarkup(
      <Gauge value={null} label="Done on time" noDataLabel="No data" size={240} shape="pill" />,
    );
    expect(html).not.toContain('data-segment="on"');
    expect(html).toContain("—");
  });
});
