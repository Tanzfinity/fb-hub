import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ViewPicker } from "./view-picker";

const labels = {
  label: "Show the rota as",
  day: "Day",
  week: "Week",
  fortnight: "2 weeks",
  dates: "Dates…",
  from: "From",
  to: "To",
  show: "Show",
};
const props = {
  hrefs: { day: "/r?view=day", week: "/r?view=week", fortnight: "/r/range?span=fortnight" },
  dates: { start: "2026-12-14", end: "2026-12-20", action: "/r/range", dept: "all" },
  labels,
};

describe("ViewPicker (owner, 15/12/2026)", () => {
  it("offers Day, Week, 2 weeks and Dates…", () => {
    const html = renderToStaticMarkup(<ViewPicker current="week" {...props} />);
    for (const l of ["Day", "Week", "2 weeks", "Dates…"]) expect(html).toContain(l);
    expect(html).toContain('href="/r?view=day"');
    expect(html).toContain('href="/r/range?span=fortnight"');
  });
  it("marks the view on screen with aria-current", () => {
    const html = renderToStaticMarkup(<ViewPicker current="day" {...props} />);
    expect(html).toMatch(
      /<a[^>]*href="\/r\?view=day"[^>]*aria-current="page"|<a[^>]*aria-current="page"[^>]*href="\/r\?view=day"/,
    );
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });
  it("Dates… is a GET form to the range page with start, end, span=custom and the department", () => {
    const html = renderToStaticMarkup(<ViewPicker current="custom" {...props} />);
    expect(html).toMatch(
      /<form[^>]*action="\/r\/range"[^>]*method="get"|<form[^>]*method="get"[^>]*action="\/r\/range"/,
    );
    expect(html).toMatch(/type="date"[^>]*name="start"|name="start"[^>]*type="date"/);
    expect(html).toMatch(/name="end"/);
    expect(html).toMatch(/name="span"[^>]*value="custom"|value="custom"[^>]*name="span"/);
    expect(html).toMatch(/name="dept"[^>]*value="all"|value="all"[^>]*name="dept"/);
    expect(html).toContain('value="2026-12-14"');
  });
  it("marks nothing for the month view, which is not in the picker", () => {
    const html = renderToStaticMarkup(<ViewPicker current="month" {...props} />);
    expect(html).not.toContain('aria-current="page"');
  });
});
