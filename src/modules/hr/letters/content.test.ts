import { describe, expect, it } from "vitest";
import {
  CONTRACT_ITEMS,
  contentFromForm,
  forPerson,
  itemsFor,
  startingContent,
  stillEmpty,
  templateContent,
} from "./content";

const start = startingContent("contract", {
  employer: "Example Inns Ltd",
  job: "Chef",
  firstDay: "05/01/2027",
});

describe("the written statement items", () => {
  it("asks for probation, benefits and required training, as GOV.UK lists them", () => {
    expect(CONTRACT_ITEMS.map((i) => i.key)).toEqual(
      expect.arrayContaining(["job", "first_day", "earlier_job", "pay", "hours", "holiday"]),
    );
    expect(CONTRACT_ITEMS.map((i) => i.key)).toEqual(
      expect.arrayContaining(["place", "length", "probation", "benefits", "training"]),
    );
    expect(CONTRACT_ITEMS.map((i) => i.key)).toEqual(
      expect.arrayContaining(["sick_pay", "other_leave", "notice", "pension", "procedures"]),
    );
  });
  it("keeps to what the database accepts", () => {
    for (const i of CONTRACT_ITEMS) {
      expect(i.key).toMatch(/^[a-z][a-z_]{1,39}$/);
      expect(i.label.length).toBeLessThanOrEqual(120);
    }
    expect(new Set(CONTRACT_ITEMS.map((i) => i.key)).size).toBe(CONTRACT_ITEMS.length);
  });
});

describe("stillEmpty", () => {
  it("names what is empty by when it is due, and never work abroad", () => {
    const e = stillEmpty("contract", start);
    expect(e.main).toContain("Employer's address");
    expect(e.main).toContain("Probation");
    expect(e.main).toContain("Benefits");
    expect(e.main).not.toContain("Job");
    expect(e.main).not.toContain("First day");
    expect(e.dayOne).toEqual(["Sick pay", "Other paid leave", "Notice"]);
    expect(e.twoMonths).toHaveLength(4);
    expect(JSON.stringify(e)).not.toContain("outside the UK");
  });
  it("counts spaces as empty, and asks nothing of other letters", () => {
    const items = start.items.map((i) => ({ ...i, value: i.key === "pay" ? "  " : "x" }));
    expect(stillEmpty("contract", { ...start, employer_address: "1 High St", items }).main).toEqual(
      ["Pay"],
    );
    expect(stillEmpty("change", startingContent("change", { employer: "X" }))).toEqual({
      main: [],
      dayOne: [],
      twoMonths: [],
    });
  });
});

describe("starting words", () => {
  it("never say that anything is legal, compliant or guaranteed", () => {
    for (const kind of ["contract", "change", "offer", "other"] as const)
      expect(JSON.stringify(startingContent(kind, { employer: "X" }))).not.toMatch(
        /complian|guarantee|\blegal/i,
      );
  });
  it("a template carries no one's first day, earlier job or pay to the next person", () => {
    const used = { ...start, items: start.items.map((i) => ({ ...i, value: `old ${i.key}` })) };
    const next = forPerson("contract", templateContent(used), {
      job: "Barista",
      firstDay: "01/02/2027",
    });
    const v = (k: string) => next.items.find((i) => i.key === k)?.value;
    expect([v("first_day"), v("earlier_job"), v("pay")]).toEqual(["01/02/2027", "", ""]);
    expect([v("holiday"), v("job")]).toEqual(["old holiday", "old job"]);
  });
});

describe("contentFromForm", () => {
  it("keeps the order of the parts and only the items this kind asks for", () => {
    const fd = new FormData();
    fd.set("title", " Offer ");
    fd.set("employer", "X Ltd");
    fd.set("item_job", "Chef");
    fd.set("item_probation", "sneaked in");
    for (const [h, t] of [
      ["A", "one"],
      ["B", "two"],
    ]) {
      fd.append("heading", h);
      fd.append("text", t);
    }
    const c = contentFromForm("offer", fd);
    expect(c.title).toBe("Offer");
    expect(c.items.map((i) => i.key)).toEqual(itemsFor("offer").map((i) => i.key));
    expect(c.items[0].value).toBe("Chef");
    expect(c.sections).toEqual([
      { heading: "A", text: "one" },
      { heading: "B", text: "two" },
    ]);
  });
});
