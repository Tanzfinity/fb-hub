import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ReadersPicker, filterPeople } from "./readers-picker";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../actions", () => ({ setSheetReaders: async () => ({}) }));

const BAR_SITE = "d1111111-1111-4111-8111-111111111111";
const BAR_ALL = "d2222222-2222-4222-8222-222222222222";
const people = [
  { id: "p1", name: "Ann", departments: ["Bar"], department_ids: [BAR_SITE], events_open: true },
  { id: "p2", name: "Ben", departments: ["Bar"], department_ids: [BAR_ALL], events_open: true },
  { id: "p3", name: "Cal", departments: ["Kitchen"], department_ids: [], events_open: false },
  { id: "p4", name: "Dee", departments: ["Kitchen"], department_ids: [], events_open: false },
];
const labels = {
  departments: "Departments",
  people: "People",
  departmentUnavailable: "Dept closed",
  personUnavailable: "Person closed",
  searchLabel: "Find",
  searchPlaceholder: "",
  departmentFilter: "Show people from",
  allDepartments: "Every department",
  noPeople: "No one",
  noDepartments: "None",
  limits: "Up to 20 departments and 50 people.",
  save: "Save readers",
  selectedTemplate: "{departments} / {people}",
};

function render(initialPeople: string[], extra: typeof people = []) {
  return renderToStaticMarkup(
    <ReadersPicker
      orgSlug="o"
      eventId="e1"
      options={{ departments: [], people: [...people, ...extra] }}
      initialDepartments={[]}
      initialPeople={initialPeople}
      labels={labels}
    />,
  );
}

function checkbox(html: string, name: string) {
  const li = html.split("<li>").find((x) => x.includes(`>${name}<`)) ?? "";
  return li.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0] ?? "";
}

describe("ReadersPicker", () => {
  it("filters people by department id, so two departments with one name stay apart", () => {
    expect(filterPeople(people, "", BAR_SITE).map((p) => p.id)).toEqual(["p1"]);
    expect(filterPeople(people, "", BAR_ALL).map((p) => p.id)).toEqual(["p2"]);
    expect(filterPeople(people, "  be ", "").map((p) => p.id)).toEqual(["p2"]);
    expect(filterPeople(people, "", "").length).toBe(4);
  });

  it("shows people Events is closed to as unavailable, with the reason", () => {
    const html = render(["p4"]);
    expect(checkbox(html, "Cal")).toMatch(/\sdisabled/);
    expect(checkbox(html, "Cal")).toContain('aria-describedby="person-hint-p3"');
    expect(html).toContain('id="person-hint-p3"');
    expect(html.split("Person closed").length - 1).toBe(2);
    // Someone already chosen can still be removed.
    expect(checkbox(html, "Dee")).not.toMatch(/\sdisabled/);
    expect(checkbox(html, "Ann")).not.toMatch(/\sdisabled/);
  });

  it("links the disabled Save button to the limits when too many are chosen", () => {
    const extra = Array.from({ length: 51 }, (_, i) => ({
      id: `x${i}`,
      name: `Extra ${i}`,
      departments: [],
      department_ids: [],
      events_open: true,
    }));
    const html = render(
      extra.map((x) => x.id),
      extra,
    );
    const save = html.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? "";
    expect(save).toMatch(/\sdisabled/);
    expect(save).toContain('aria-describedby="reader-limits-e1"');
    expect(html).toContain('id="reader-limits-e1"');
    expect(render([]).match(/<button[^>]*type="submit"[^>]*>/)?.[0]).not.toContain(
      "aria-describedby",
    );
  });
});
