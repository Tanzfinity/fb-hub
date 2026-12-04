import { describe, expect, it } from "vitest";
import {
  allergenFingerprint,
  describeAllergens,
  matchesSearch,
  matrixCell,
  parseApprovedAllergens,
  parseApprovedComponents,
  readIngredientForm,
  splitApproved,
} from "./format";
import { ALLERGEN_KEYS } from "./constants";

const name = (k: string) =>
  ({ milk: "milk", gluten: "cereals containing gluten", tree_nuts: "tree nuts" })[k] ?? k;
const kind = (k: string) => k;

describe("parseApprovedAllergens", () => {
  it("keeps known allergens in FSA order and drops malformed rows", () => {
    const parsed = parseApprovedAllergens([
      { key: "tree_nuts", status: "may_contain", kinds: ["almond"], sources: [""] },
      { key: "milk", status: "contains", kinds: [], sources: ["Butter"] },
      { key: "unknown", status: "contains" },
      { key: "gluten", status: "not_present" },
      null,
    ]);
    expect(parsed.map((p) => p.key)).toEqual(["milk", "tree_nuts"]);
    expect(parsed[1]).toEqual({
      key: "tree_nuts",
      status: "may_contain",
      kinds: ["almond"],
      sources: [""],
    });
  });

  it("returns nothing for non-arrays", () => {
    expect(parseApprovedAllergens(null)).toEqual([]);
    expect(parseApprovedAllergens({})).toEqual([]);
  });
});

describe("parseApprovedComponents", () => {
  it("reads labelled lines and their allergens", () => {
    const parsed = parseApprovedComponents([
      {
        label: "Pastry",
        contains: [{ key: "gluten", kinds: ["wheat"] }, { key: "x" }],
        may_contain: [],
      },
      { nope: true },
    ]);
    expect(parsed).toEqual([
      { label: "Pastry", contains: [{ key: "gluten", kinds: ["wheat"] }], may_contain: [] },
    ]);
  });
});

describe("describeAllergens", () => {
  it("names the cereal or nut in brackets, in FSA order", () => {
    expect(
      describeAllergens(
        [
          { key: "tree_nuts", kinds: ["almond"] },
          { key: "milk", kinds: [] },
          { key: "gluten", kinds: ["wheat", "barley"] },
        ],
        name,
        kind,
      ),
    ).toBe("cereals containing gluten (wheat, barley), milk, tree nuts (almond)");
  });
});

describe("splitApproved and matrixCell", () => {
  const list = parseApprovedAllergens([
    { key: "milk", status: "contains", kinds: [], sources: [] },
    { key: "sesame", status: "may_contain", kinds: [], sources: [] },
  ]);
  it("splits contains from may contain", () => {
    const { contains, mayContain } = splitApproved(list);
    expect(contains.map((c) => c.key)).toEqual(["milk"]);
    expect(mayContain.map((c) => c.key)).toEqual(["sesame"]);
  });
  it("finds a cell or returns null", () => {
    expect(matrixCell(list, "milk")?.status).toBe("contains");
    expect(matrixCell(list, "eggs")).toBeNull();
  });
});

describe("readIngredientForm", () => {
  it("reads all 14 rows with defaults", () => {
    const fd = new FormData();
    fd.set("status_gluten", "contains");
    fd.append("kinds_gluten", "wheat");
    fd.append("kinds_gluten", "oats");
    fd.set("status_sesame", "may_contain");
    fd.set("note_sesame", "  Supplier label  ");
    const rows = readIngredientForm(fd);
    expect(rows).toHaveLength(ALLERGEN_KEYS.length);
    expect(rows.find((r) => r.key === "gluten")).toEqual({
      key: "gluten",
      status: "contains",
      kinds: ["wheat", "oats"],
      note: "",
    });
    expect(rows.find((r) => r.key === "sesame")?.note).toBe("Supplier label");
    expect(rows.find((r) => r.key === "milk")?.status).toBe("not_checked");
  });
});

describe("matchesSearch", () => {
  it("ignores case and accents", () => {
    expect(matchesSearch("creme", "Crème brûlée")).toBe(true);
    expect(matchesSearch("PIE", null, "Apple pie")).toBe(true);
    expect(matchesSearch("soup", "Apple pie")).toBe(false);
    expect(matchesSearch("  ", "anything")).toBe(true);
  });
});

describe("allergenFingerprint", () => {
  it("matches the database's format", () => {
    expect(
      allergenFingerprint([
        { allergen_key: "celery", status: "not_present", kinds: [] },
        { allergen_key: "milk", status: "contains", kinds: ["butter", "cream"] },
      ]),
    ).toBe("celery:not_present:;milk:contains:butter,cream");
  });
});
