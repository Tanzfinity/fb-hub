import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";

/**
 * The rota laid out like the FINAL-rota board (plan 2026-12-12-rota-board-match, Stage A).
 * These read the sources: the board is a large client component that needs a live session.
 */
const read = (p: string) => readFileSync(p, "utf8");
const page = read("src/app/app/[orgSlug]/rota/page.tsx");
const board = read("src/modules/rota/components/rota-board.tsx");
const parts = read("src/modules/rota/components/view-toolbar.tsx");
const head = read("src/modules/rota/components/rota-head.tsx");
const css = read("src/app/globals.css");
const all = page + board + parts + head;

describe("page head", () => {
  it("has its own h1 title and the week line", () => {
    expect(head).toContain("<h1");
    expect(page).toContain("rotaHeadLine(");
  });
  it("department pills are links that set the existing dept parameter", () => {
    expect(parts).toContain("pillParam(");
    expect(parts).toMatch(/aria-current=\{[^}]*\}/);
    expect(parts).toContain("dept:");
  });
  it("Build week and Publish are only for people who can manage the rota", () => {
    expect(board).toMatch(/const planActions =\s*manager && pub \?/);
    expect(board).toMatch(/planActions[\s\S]{0,400}tb\("build"\)/);
  });
  it("groups by department unless the address says otherwise", () => {
    expect(page).toMatch(/: "department";/);
  });
  it("Print sits in the head, with its own button", () => {
    expect(parts).toMatch(/export (async )?function PrintButton/);
  });
});

describe("grid", () => {
  it("the header row is pale blue on screen only", () => {
    expect(board).toContain("rota-head-row");
    const start = css.indexOf("@media screen {\n  .dept-ink");
    const block = css.slice(start, css.indexOf("\n}\n", start));
    expect(start).toBeGreaterThan(-1);
    expect(block).toContain(".rota-head-row");
  });
  it("a shift box shows the time and names the job and department for screen readers", () => {
    expect(board).toContain("shiftName(");
    expect(board).toMatch(/trigger=\{/);
  });
  it("a department row reads NAME · N PEOPLE · H H", () => {
    expect(board).toMatch(/tb\(\s*"groupLine"/);
    expect(messages.rota.board.groupLine).toBe(
      "{name} · {people, plural, one {# person} other {# people}} · {hours} h",
    );
  });
  it("has an Hours column from the week hours", () => {
    expect(board).toContain('tb("hoursColumn")');
    expect(board).toMatch(/rota-hours/);
  });
  it("print keeps the old group row look", () => {
    expect(board).toContain("print:font-semibold print:tracking-normal print:normal-case");
  });
});

describe("every tool from today's page is still reachable", () => {
  const keys = [
    'tb("build")',
    'tb("publishRota")',
    'tb("recordLeave")',
    'tb("revert")',
    'tb("lock.lock")',
    'tb("fullScreen")',
    'tb("spotlight.label")',
    "tb(`mode.${m}`)",
    'tb("key.title")',
    'tb("stats.title")',
    't("tools.planning")',
    't("tools.weekPlan")',
    't("board.history.open")',
    't("tools.leave")',
    't("people.open")',
    't("tools.timesheets")',
    't("tools.csv")',
    't("tools.xlsx")',
    't("clockIn")',
    't("myShifts")',
    't("addShift")',
    'tv("fortnight")',
    'tv("month")',
    'tv("group")',
    'tv("sort")',
    'tv("print")',
  ];
  it.each(keys)("%s", (k) => {
    expect(all).toContain(k);
  });
});

describe("Guests expected row (FINAL-rota board)", () => {
  it("is the first row of the grid body, before the cover and open-shift rows", () => {
    const body = board.slice(board.indexOf("<tbody>"));
    const g = body.indexOf('tb("guests.title")');
    expect(g).toBeGreaterThan(0);
    expect(g).toBeLessThan(body.indexOf("props.coverCells && statsOpen"));
  });
  it("shows B/L/D per meal, events marked ★ with guests and time, and the week's dinners", () => {
    expect(board).toContain("MEALS.map");
    expect(board).toContain('tb("guests.eventLine"');
    expect(board).toContain('tb("guests.dinners"');
    const g = messages.rota.board.guests;
    expect(g.title).toBe("Guests expected");
    expect(g.hint).toBe("From bookings and your covers forecast. Events are marked ★.");
    expect([g.letter.breakfast, g.letter.lunch, g.letter.dinner]).toEqual(["B", "L", "D"]);
    expect(g.eventLine).toBe("{guests, plural, one {# guest} other {# guests}} · {time}");
  });
  it("loads events and meal covers in the page's one parallel batch", () => {
    expect(page).toMatch(/loadForecastMeals\(/);
    expect(page).toMatch(/\.from\("ev_events"\)/);
    expect(page).toMatch(/guests: guestsRow/);
  });
});

describe("Met Office weather in the day headers (FINAL-rota board)", () => {
  it("reads the week's forecast for the site and passes it to the board", () => {
    expect(page).toContain('.from("weather_forecasts")');
    expect(page).toContain("weather: weatherProp");
  });
  it("shows the symbol and high/low next to the day, on the grid and the phone day list", () => {
    expect(board.match(/<DayWeather\s+weather=\{props\.weather\.days\[d\.date\]\}/g)?.length).toBe(
      2,
    );
  });
  it("credits the Met Office whenever weather is shown, else No data or the position hint", () => {
    expect(page).toMatch(/twx\("credit"\)[\s\S]*twx\("setPosition"\)[\s\S]*twx\("noData"\)/);
    expect(messages.weather.credit).toBe("Data supplied by the Met Office");
  });
  it("puts the credit under the tools bar, so the grid keeps the full width", () => {
    const note = board.indexOf("props.weather?.note");
    expect(note).toBeGreaterThan(board.indexOf('aria-label={tb("toolsBar")}'));
  });
  it("draws coloured weather pictures from the weather tokens, light and dark", () => {
    const icon = read("src/components/weather/weather-icon.tsx");
    const day = read("src/components/weather/day-weather.tsx");
    expect(day).toContain("<WeatherIcon");
    for (const token of [
      "--wx-sun",
      "--wx-moon",
      "--wx-cloud",
      "--wx-rain",
      "--wx-snow",
      "--wx-bolt",
    ]) {
      expect(icon).toContain(`var(${token})`);
      expect(css.match(new RegExp(`${token}:`, "g"))?.length).toBeGreaterThanOrEqual(2);
    }
    expect(icon + day).not.toContain("lucide-react");
  });
});
