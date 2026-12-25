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
  it("the header row has its own colour on screen only", () => {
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
    'tvs("fortnight")',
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
    expect(board.match(/<DayWeather\s+weather=\{props\.weather\.days\[d\.date\]/g)?.length).toBe(2);
  });
  it("keeps every day's weather in the same place: top line, a box always, '–' when there is none", () => {
    expect(board).toContain("<DayWeather weather={props.weather.days[d.date] ?? null} />");
    expect(board).toMatch(
      /sticky top-0 z-20 border-b bg-\(--rota-head\) px-2 py-3 text-left align-top/,
    );
    const day = read("src/components/weather/day-weather.tsx");
    expect(day).toMatch(/if \(!weather\)[\s\S]*t\("noData"\)[\s\S]*border-dashed/);
    expect(day).not.toMatch(/\{picture \? \(\s*<span/);
  });
  it("fits the weather to a narrow column: low under high, then under the day, never cut off", () => {
    expect(board).toContain('className="@container/day block"');
    expect(board).toContain("@max-[126px]/day:flex-col");
    expect(read("src/components/weather/day-weather.tsx")).toContain("@max-[160px]/day:flex-col");
  });
  it("anchors hidden labels to the grid's scroll box, so the page cannot grow below its content", () => {
    expect(board).toMatch(/"rota-shape bg-surface relative overflow-auto[ "]/);
  });
  it("credits the Met Office whenever weather is shown, else No data or the position hint", () => {
    expect(page).toMatch(/twx\("credit"\)[\s\S]*twx\("setPosition"\)[\s\S]*twx\("noData"\)/);
    expect(messages.weather.credit).toBe("Data supplied by the Met Office");
  });
  it("puts the credit under the tools bar, so the grid keeps the full width", () => {
    const note = board.indexOf("props.weather?.note");
    expect(note).toBeGreaterThan(board.indexOf('aria-label={tb("toolsBar")}'));
  });
  it("draws the board's weather pictures from the weather tokens, light and dark", () => {
    const icon = read("src/components/weather/weather-icon.tsx");
    const day = read("src/components/weather/day-weather.tsx");
    expect(day).toContain("<WeatherIcon");
    for (const token of [
      "--wx-sun-fill",
      "--wx-sun-stroke",
      "--wx-cloud-fill",
      "--wx-cloud-stroke",
      "--wx-rain-cloud",
      "--wx-rain",
      "--wx-snow",
      "--wx-bolt",
    ]) {
      expect(icon).toContain(`var(${token})`);
      expect(css.match(new RegExp(`${token}:`, "g"))?.length).toBeGreaterThanOrEqual(3);
    }
    expect(icon + day).not.toContain("lucide-react");
  });
  it("shows the high and low first, then the picture in a small rounded box (FINAL-rota)", () => {
    const day = read("src/components/weather/day-weather.tsx");
    expect(day.indexOf("<WeatherIcon")).toBeGreaterThan(day.indexOf("temp(weather.max)"));
    expect(day).toMatch(/size-\[30px\][^"]*rounded-\[9px\]|rounded-\[9px\][^"]*size-\[30px\]/);
  });
});

describe("FINAL-rota colours (owner, 12/12/2026)", () => {
  it("paints the header row cells through --rota-head: Sunrise peach on screen, the old pale blue for paper", () => {
    expect(css).toContain("--rota-head: #dcebfa;"); // :root, for print
    expect(css.match(/--rota-head: #ffe4d1;/g)).toHaveLength(1); // Sunrise light
    expect(css.match(/--rota-head: #4a2f28;/g)).toHaveLength(2); // Sunrise dark, both blocks
    const head = board.slice(board.indexOf('<tr className="rota-head-row">'));
    expect(head.slice(0, 6000)).not.toMatch(/border-border bg-surface sticky top-0/);
    expect(head.slice(0, 6000)).toContain("bg-(--rota-head)");
  });
  it("has no 'On during' row on the grid", () => {
    expect(board).not.toContain('tb("bands.title")');
  });
  it("uses the board's department colours in light mode", () => {
    const light = /(?:^|\n):root\s*\{([^}]*)\}/.exec(css)![1];
    expect(light).toContain("--dept-blue: #2f7fd0;");
    expect(light).toContain("--dept-orange: #d4621f;");
    expect(light).toContain("--dept-violet: #7a52d1;");
    expect(light).toContain("--dept-teal: #0e8f9c;");
  });
  it("tints department bands like the shifts", () => {
    expect(css).toMatch(/\.dept-band\s*\{[^}]*14%/);
  });
  it("draws the meal letters in the board's colours", () => {
    for (const m of ["breakfast", "lunch", "dinner"]) expect(board).toContain(`--meal-${m}-bg`);
  });
});

describe("Departments: all, several or one (owner, 12/12/2026)", () => {
  it("starts the pills with an 'All departments' pill that links to dept=all", () => {
    const pills = parts.slice(parts.indexOf("export async function DeptPills"));
    expect(pills).toContain('tv("allDepartments")');
    expect(pills).toContain('href("all")');
    expect(pills).toMatch(/aria-current=\{filter\.all \? "true" : undefined\}/);
  });
  it("explains that several departments can be chosen", () => {
    const msgs = read("src/messages/en-GB.json");
    expect(msgs).toContain('"allDepartments": "All departments"');
    expect(msgs).toContain("Choose one or more departments to show");
  });
});

describe("Windy days (owner, 12/12/2026)", () => {
  const icon = read("src/components/weather/weather-icon.tsx");
  const dw = read("src/components/weather/day-weather.tsx");
  it("has the board's wind picture and shows it on windy days with a wind label", () => {
    expect(icon).toContain("M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7");
    expect(dw).toMatch(/weather\.windy \? "windy" : weather\.symbol/);
    expect(dw).toContain('t("windGusts"');
    expect(page).toContain("wind_mph, gust_mph");
  });
});

describe("Notices as small buttons (owner, 15/12/2026)", () => {
  it("has no full-width busy-days note any more", () => {
    expect(board).not.toContain("bg-warning-tint flex flex-col gap-3 rounded-xl");
  });
  it("puts the notices beside the week line in the head", () => {
    expect(head).toMatch(/notices\?: React\.ReactNode/);
    expect(board).toMatch(/notices=\{/);
  });
  it("shows busy days as a short button that keeps Add a shift inside it", () => {
    expect(board).toMatch(/<NoticeButton[\s\S]{0,200}busyLabel/);
    expect(page).toMatch(/busyLabel[,:]/);
    expect(messages.rota.board.notices.busy).toBe("Busy: {days}");
  });
  it("makes the warnings, lock and practice notes buttons too", () => {
    expect(page).toMatch(/<NoticeButton[\s\S]{0,200}notices\.warnings/);
    expect(board).toMatch(/<NoticeButton[\s\S]{0,200}notices\.locked/);
    expect(page).toMatch(/<NoticeButton[\s\S]{0,200}notices\.practice/);
    expect(page).not.toContain("<PmsPracticeNote />");
  });
  it("always labels practice figures, for staff too", () => {
    expect(page).toMatch(/const practice =\s*pmsRows\.some\(\(r\) => r\.source === "practice"\)/);
  });
  it("gives the day view the same notices", () => {
    const dayHead = page.slice(page.indexOf('{view === "day" ? ('), page.indexOf("<DayStrip"));
    expect(dayHead).toContain("notices={");
    expect(dayHead).not.toContain("warningBadge ? <div");
  });
});

describe("Busy days this week (owner, 12/12/2026)", () => {
  const picker = read("src/modules/rota/components/person-day-picker.tsx");
  it("is worked out for rota managers only", () => {
    expect(page).toMatch(/const busy =\s*manager && guestsRow/);
  });
  it("names only a department the manager plans in the staffing line (owner, 15/12/2026)", () => {
    const start = page.indexOf("busyDays({");
    const call = page.slice(start, page.indexOf(": null;", start));
    expect(call).toContain("departments: data.plannable");
  });
  it("Add a shift picks the busiest day in the shift form", () => {
    expect(page).toContain("busyDay: busy?.busiest");
    expect(board).toMatch(/new CustomEvent\(ADD_SHIFT_DAY, \{ detail: props\.head\.busyDay \}\)/);
    expect(picker).toMatch(/addEventListener\(ADD_SHIFT_DAY/);
  });
});

describe("View picker and free date range (owner, 15/12/2026)", () => {
  const range = read("src/app/app/[orgSlug]/rota/range/page.tsx");
  it("the week and day views share a head with the picker", () => {
    expect(page).toMatch(/const nav = \([\s\S]{0,200}<ViewPicker/);
    expect(page).toMatch(/<ViewPicker[\s\S]{0,120}current=\{view\}/);
  });
  it("the range page shows the picker and reads a custom end date", () => {
    expect(range).toContain("<ViewPicker");
    expect(range).toMatch(/span === "custom"/);
    expect(range).toMatch(/rangeDays\(start, span, end\)/);
    expect(range).toContain('t("clipped"');
  });
  it("More keeps Month and This week but no longer repeats Day, Week and 2 weeks", () => {
    expect(parts).toContain('tv("month")');
    expect(parts).toContain('t("thisWeek")');
    expect(parts).not.toContain('tv("fortnight")');
    expect(parts).not.toMatch(/viewLink\(tv\("day"\)/);
  });
  it("has the picker and range messages", () => {
    const r = messages.rota as unknown as Record<string, Record<string, string>>;
    expect(r.views).toMatchObject({
      day: "Day",
      week: "Week",
      fortnight: "2 weeks",
      dates: "Dates…",
    });
    expect(r.range.clipped).toBe("Showing the first 31 days");
    expect(r.range.customTitle).toBe("{from} – {to}");
  });
});

describe("Drag shifts on the Day view (owner, 15/12/2026)", () => {
  const dayView = read("src/modules/rota/components/day-view.tsx");
  const timeline = read("src/modules/rota/components/day-timeline.tsx");
  it("only managers get the drag timeline, with the lock and their departments", () => {
    expect(page).toMatch(/drag=\{\s*manager\s*\?/);
    expect(page).toMatch(/drag=\{[\s\S]{0,400}locked: calendar\.locked/);
    expect(page).toMatch(/drag=\{[\s\S]{0,400}allDepartments: data\.scope\.all/);
    expect(dayView).toContain("<DayTimeline");
    expect(dayView).toContain("canDrag(");
  });
  it("saves through the same review as the week grid, never directly", () => {
    expect(timeline).toContain('"use client"');
    expect(timeline).toContain("<ReviewDialog");
    expect(timeline).toContain("toUpdateOp(");
    expect(timeline).not.toMatch(/from "\.\.\/board-actions"/);
  });
  it("a bar is still a link to the shift page, and Escape cancels a drag", () => {
    expect(timeline).toContain("<Link");
    expect(timeline).toContain('"Escape"');
  });
  it("has the drag messages", () => {
    const d = (messages.rota as unknown as Record<string, Record<string, string>>).dayDrag;
    expect(Object.keys(d)).toEqual(
      expect.arrayContaining(["unsaved", "review", "discard", "hint", "moveTo"]),
    );
  });
});
