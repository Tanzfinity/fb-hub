import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MonthSteps } from "@/components/app-shell/month-steps";
import { monthView } from "@/core/month-view";
import messages from "@/messages/en-GB.json";
import { DateSteps, DaySteps, WeekSteps } from "./date-steps";

const draw = (part: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {part}
    </NextIntlClientProvider>,
  );
const week = (w: string) => `/rota?week=${w}&amp;dept=all`.replace("&amp;", "&");
/** The named links: [name, address]. */
const arrows = (html: string) =>
  [...html.matchAll(/<a [^>]*aria-label="([^"]+)"[^>]*href="([^"]+)"/g)].map((m) => [
    m[1],
    m[2].replace(/&amp;/g, "&"),
  ]);

describe("DateSteps", () => {
  it("is the arrow back, the date, the arrow on, in that order, in a named group", () => {
    const html = draw(
      <DateSteps
        previous={{ href: "/a", label: "Previous month" }}
        next={{ href: "/b", label: "Next month" }}
      >
        May 2026
      </DateSteps>,
    );
    expect(html).toMatch(/role="group" aria-label="Change the date"/);
    const at = ["Previous month", "May 2026", "Next month"].map((w) => html.indexOf(w));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(html).not.toContain("<details");
  });

  it("keeps a grey arrow, which goes nowhere, at the end of what can be opened", () => {
    const html = draw(
      <DateSteps previous={null} next={null}>
        Latest
      </DateSteps>,
    );
    expect(html).not.toContain("<a ");
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Nothing earlier to open"');
    expect(html).toContain('aria-label="Nothing later to open"');
  });
});

describe("WeekSteps", () => {
  it("steps seven days and offers This week only from another week", () => {
    const html = draw(<WeekSteps monday="2026-12-28" thisMonday="2026-12-21" href={week} />);
    expect(arrows(html)).toEqual([
      ["Previous week", week("2026-12-21")],
      ["Next week", week("2027-01-04")],
    ]);
    expect(html).toContain("28/12/2026 – 03/01/2027");
    expect(html).toContain("This week");
    expect(
      draw(<WeekSteps monday="2026-12-21" thisMonday="2026-12-21" href={week} />),
    ).not.toContain("This week");
  });

  it("opens a date field that keeps the rest of the address", () => {
    const html = draw(<WeekSteps monday="2026-12-21" thisMonday="2026-12-21" href={week} />);
    expect(html).toMatch(/<form [^>]*action="\/rota" method="get"/);
    expect(html).toMatch(/type="hidden" name="dept" value="all"/);
    expect(html).not.toMatch(/type="hidden" name="week"/);
    const field = /<input[^>]*type="date"[^>]*>/.exec(html)![0];
    expect(field).toContain('name="week"');
    expect(field).toContain('value="2026-12-21"');
    expect(html).toMatch(/<label[^>]*>Go to the week of/);
  });

  it("stops at the last week that can be opened, and so does the date field", () => {
    const html = draw(
      <WeekSteps monday="2026-12-21" thisMonday="2026-12-21" last="2026-12-21" href={week} />,
    );
    expect(arrows(html).map((a) => a[0])).toEqual(["Previous week"]);
    expect(html).toContain('max="2026-12-27"');
  });
});

describe("DaySteps", () => {
  const href = (d: string) => `/count?day=${d}`;
  it("steps over the end of a month and offers Today only from another day", () => {
    const html = draw(
      <DaySteps day="2026-12-31" today="2027-01-01" last="2027-01-01" href={href} name="day" />,
    );
    expect(arrows(html)).toEqual([
      ["Previous day", href("2026-12-30")],
      ["Next day", href("2027-01-01")],
    ]);
    expect(html).toMatch(/<a [^>]*>Today<\/a>/);
  });

  it("has no date field where the page has its own, and no day after the last", () => {
    const html = draw(
      <DaySteps day="2027-01-01" today="2027-01-01" last="2027-01-01" href={href} name={null} />,
    );
    expect(html).not.toContain("<details");
    expect(html).not.toContain("Today");
    expect(arrows(html).map((a) => a[0])).toEqual(["Previous day"]);
  });
});

describe("MonthSteps", () => {
  const steps = (month?: string) =>
    draw(
      <MonthSteps
        view={monthView({ month, since: "2026-01-05", path: "/waste", today: "2026-12-10" })}
      />,
    );
  it("offers Latest only from a month", () => {
    expect(steps()).not.toMatch(/<a [^>]*>Latest<\/a>/);
    expect(steps("2026-05")).toMatch(/<a [^>]*href="\/waste"[^>]*>Latest<\/a>/);
  });
});

/** One way to move between dates (owner, 01/01/2027). This reads the sources. */
describe("every page uses the shared part", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? files(join(dir, e.name))
        : /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name)
          ? [join(dir, e.name)]
          : [],
    );
  /** Arrows that do not change the date of a page. */
  const OTHER = new Set([
    // The pages of a bill.
    "src/modules/finance/components/bill-photo.tsx",
    // A guest picks a day on the spa's own website.
    "src/modules/spa/online/components/booking-flow.tsx",
  ]);
  it("no page draws its own arrows or links to another date", () => {
    const own = ["src/app/app", "src/modules"]
      .flatMap(files)
      .filter((f) => !OTHER.has(f))
      .filter((f) => {
        // Without its comments.
        const text = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
        return (
          /\bChevronLeft\b|[‹›]/.test(text) ||
          [...text.matchAll(/<Link\b[\s\S]*?<\/Link>/g)].some(([link]) =>
            /href=\{[^\n]*\badd(Days|Months)\([^)]*-?\d+\)/.test(link),
          )
        );
      });
    expect(own).toEqual([]);
  });
});
