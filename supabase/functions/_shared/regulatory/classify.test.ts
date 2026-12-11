import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { categoryAreas } from "@/modules/regulatory/categories";
import {
  CATEGORY_AREAS,
  classify,
  isNoiseTitle,
  isRelevantEntry,
  legislationTypeOf,
  matchesKeywordRule,
  type Nation,
} from "./classify.ts";
import { legislationExtent } from "./parse-legislation.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

describe("classify", () => {
  it("files FSA allergen guidance under food safety, F&B and the kitchen", () => {
    const c = classify({
      title: "Allergen guidance for food businesses",
      summary: "How to give allergen information to customers.",
      authority: "Food Standards Agency",
      sourceCategories: ["food_safety"],
      sourceNations: ["england", "wales", "northern_ireland"],
      govukDocumentType: "detailed_guide",
    });
    expect(c.docType).toBe("guidance");
    expect(c.categories).toEqual(["food_safety"]);
    expect(c.areas).toContain("fnb");
    expect(c.departmentKinds).toContain("kitchen");
    expect(c.nations).toEqual(["england", "wales", "northern_ireland"]);
  });

  it("takes a UK SI's nations from its stated extent, never wider", () => {
    const c = classify({
      title: "The Food Information (Amendment) Regulations 2026",
      summary: null,
      authority: "legislation.gov.uk",
      sourceCategories: [],
      sourceNations: ["england", "wales", "scotland", "northern_ireland"],
      legislationType: "uksi",
      extent: ["england", "wales"],
    });
    expect(c.docType).toBe("legislation");
    expect(c.nations).toEqual(["england", "wales"]);
    expect(c.categories).toContain("food_safety");
  });

  it("prefers the nation a title names over the legal extent, which can be wider", () => {
    const base = {
      summary: null,
      authority: "legislation.gov.uk",
      sourceCategories: [],
      sourceNations: ["england", "wales", "scotland", "northern_ireland"],
      legislationType: "uksi",
      extent: ["england", "wales", "scotland", "northern_ireland"] as Nation[],
    };
    expect(
      classify({ ...base, title: "The Food Safety and Hygiene (England) Regulations 2013" })
        .nations,
    ).toEqual(["england"]);
    expect(
      classify({ ...base, title: "The Food Hygiene Rating (Wales) (Amendment) Regulations 2026" })
        .nations,
    ).toEqual(["wales"]);
    expect(
      classify({ ...base, title: "The Employment Tribunals (England and Wales) Rules 2026" })
        .nations,
    ).toEqual(["england", "wales"]);
    expect(classify({ ...base, title: "Food Safety Act 1990" }).nations).toHaveLength(4);
  });

  it("keeps only the source's categories when no keyword matches", () => {
    const c = classify({
      title: "Annual report and accounts",
      summary: null,
      authority: "Health and Safety Executive",
      sourceCategories: ["health_safety"],
      sourceNations: ["england"],
      govukDocumentType: "corporate_report",
    });
    expect(c.categories).toEqual(["health_safety"]);
    expect(c.areas).toEqual(["safety", "operations"]);
  });

  it("reads news as an announcement and adds keyword categories after the source's", () => {
    const c = classify({
      title: "National Minimum Wage rises in April",
      summary: "New rates for employers",
      authority: "HMRC",
      sourceCategories: ["consumer"],
      sourceNations: ["england"],
      govukDocumentType: "press_release",
    });
    expect(c.docType).toBe("announcement");
    expect(c.categories).toEqual(["consumer", "employment"]);
    expect(c.areas).toEqual(["fnb", "finance", "people"]);
  });

  it("files an item with no category at all under other", () => {
    const c = classify({
      title: "Corporate report",
      summary: null,
      authority: "X",
      sourceCategories: [],
      sourceNations: [],
    });
    expect(c.categories).toEqual(["other"]);
    expect(c.nations).toEqual([]);
  });

  it("keeps the area table in step with the app's", () => {
    expect(CATEGORY_AREAS).toEqual(categoryAreas);
  });

  it("finds the legislation type in an address", () => {
    expect(legislationTypeOf("https://www.legislation.gov.uk/uksi/2019/1218")).toBe("uksi");
    expect(legislationTypeOf("https://www.legislation.gov.uk/ukpga/1990/16/section/8")).toBe(
      "ukpga",
    );
    expect(legislationTypeOf("https://www.gov.uk/guidance/x")).toBeUndefined();
  });
});

describe("legislationExtent", () => {
  it("reads the document's stated extent, and nothing when it states none", () => {
    expect(legislationExtent(fixture("legislation-ukpga-1990-16-s8.xml"))).toEqual([
      "england",
      "wales",
      "scotland",
      "northern_ireland",
    ]);
    expect(legislationExtent(fixture("legislation-uksi-2019-1218.xml"))).toBeNull();
    expect(legislationExtent('<Legislation RestrictExtent="E+W">')).toEqual(["england", "wales"]);
    expect(legislationExtent('<Legislation RestrictExtent="S">')).toEqual(["scotland"]);
  });

  it("treats GOV.UK corporate, statistics and transparency titles as noise", () => {
    expect(isNoiseTitle("Corporate report: Health and Safety Executive annual report")).toBe(true);
    expect(isNoiseTitle("Accredited official statistics: Health and Safety statistics")).toBe(true);
    expect(isNoiseTitle("Transparency data: Food Standards Agency Board meeting")).toBe(true);
    expect(isNoiseTitle("Official Statistics: Individuals referred")).toBe(true);
    expect(isNoiseTitle("Guidance: Data protection fining")).toBe(false);
    expect(isNoiseTitle("Make a claim to an employment tribunal")).toBe(false);
  });
});

describe("keyword rules seen on live feeds (11/12/2026)", () => {
  it("does not treat the regulator's own name as a food safety topic", () => {
    expect(
      matchesKeywordRule(
        "Food Standards Agency Board meeting takes place today\nThe Food Standards Agency board meets in public.",
      ),
    ).toBe(false);
    expect(
      matchesKeywordRule("FSA and FSS call for evidence\nFood Standards Scotland and the FSA."),
    ).toBe(false);
  });

  it("still keeps real food standards and hygiene topics", () => {
    expect(matchesKeywordRule("Food standards for allergen labelling")).toBe(true);
    expect(matchesKeywordRule("Food hygiene rating scheme changes")).toBe(true);
  });

  it("does not file everyday tips under employment", () => {
    const c = classify({
      title: "Hosting at Christmas? Simple festive food tips for sharing food safely",
      summary: null,
      authority: "Food Standards Agency",
      sourceCategories: ["food_safety"],
      sourceNations: ["england"],
    });
    expect(c.categories).not.toContain("employment");
  });

  it("keeps the tips law under employment", () => {
    for (const title of [
      "The Code of Practice (Fair and Transparent Distribution of Tips) Regulations 2026",
      "Employment (Allocation of Tips) Act 2023: guidance",
      "Tipping and service charges at work",
      "The Tips Regulations 2026",
    ]) {
      const c = classify({
        title,
        summary: null,
        authority: "x",
        sourceCategories: [],
        sourceNations: [],
      });
      expect(c.categories).toContain("employment");
    }
  });
});

describe("isRelevantEntry (feed items decided on live, 11/12/2026)", () => {
  it("keeps entries with a keyword in the title", () => {
    for (const title of [
      "Make a claim to an employment tribunal",
      "Guidance: Data protection fining",
      "The Code of Practice (Fair and Transparent Distribution of Tips) Regulations 2026",
      "New advice hub to help disabled people understand their rights at work",
    ]) {
      expect(isRelevantEntry(title, null)).toBe(true);
    }
  });

  it("keeps GOV.UK guidance whose summary matches", () => {
    expect(
      isRelevantEntry(
        "Policy paper: FSA recognition of third-party guidance",
        "Guidance for food businesses.",
      ),
    ).toBe(true);
  });

  it("drops news, cases and reports that match only in the summary", () => {
    for (const title of [
      "Suspected abuse of a dominant position by Meta in relation to its treatment of third-party AI assistants",
      "UK strategic export controls",
      "FSA’s Food Crime Unit records busiest year on record",
      "Cell-Cultivated Products Sandbox extended by a year",
    ]) {
      expect(isRelevantEntry(title, "Food business licence, consumer and personal data.")).toBe(
        false,
      );
    }
  });

  it("drops independent reports even with a keyword in the title", () => {
    expect(
      isRelevantEntry(
        "Independent report: Processing of personal data for the purposes of journalism",
        null,
      ),
    ).toBe(false);
  });
});
