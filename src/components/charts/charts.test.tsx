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
    />,
  );

  it("is an image with a summary, one bar per day with a value and a Today label", () => {
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Checks done each day over the last 7 days"');
    expect(html.match(/data-bar/g)).toHaveLength(6);
    expect(html).toContain(">Today</text>");
  });

  it("uses the tokens checked in contrast.test.ts: --foreground bars, --accent for today", () => {
    expect(html.match(/class="fill-foreground"/g)).toHaveLength(5);
    expect(html.match(/class="fill-accent"/g)).toHaveLength(1);
    expect(html).not.toContain("fill-primary");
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
