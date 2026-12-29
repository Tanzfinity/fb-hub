import { describe, expect, it } from "vitest";
import { colourForm, readBusinessColours } from "./choice";
import { readHex } from "./maths";
import { PALETTE_IDS } from "./palettes";
import { businessStyle } from "./style";

const css = (value: unknown) => businessStyle(readBusinessColours(value))?.css ?? null;

describe("readBusinessColours", () => {
  it("reads a palette and own colours", () => {
    for (const palette of PALETTE_IDS)
      expect(readBusinessColours({ palette })).toEqual({ palette });
    const own = { main: "#0f5c6e", support: "#f3c9a5" };
    expect(readBusinessColours(own)).toEqual(own);
    expect(readBusinessColours({ ...own, page: "#fefefe" })).toEqual({ ...own, page: "#fefefe" });
  });

  it.each([
    [undefined], // a database without the column yet
    [null],
    ["mulled-wine"],
    [[]],
    [{}],
    [{ palette: "sunrise" }],
    [{ palette: "constructor" }],
    [{ palette: "__proto__" }],
    [{ palette: "bordo", main: "#000000" }],
    [{ main: "#0f5c6e" }],
    [{ main: "#0f5c6e", support: "red" }],
    [{ main: "#0f5c6e", support: "#f3c9a5;}body{display:none" }],
    [{ main: "#0f5c6e\n", support: "#f3c9a5" }],
    [{ main: "#0f5c6e", support: "#f3c9a5", page: "</style><script>" }],
    [{ main: "#0f5c6e", support: "#f3c9a5", extra: 1 }],
  ])("treats %j as Sunrise, with nothing written into the page", (value) => {
    expect(readBusinessColours(value)).toBeNull();
    expect(css(value)).toBeNull();
  });
});

describe("readHex", () => {
  it("takes a colour as people write it", () => {
    expect(readHex(" 0F5C6E ")).toBe("#0f5c6e");
    expect(readHex("#ABCDEF")).toBe("#abcdef");
  });
  it.each(["", "#", "#fff", "teal", "#12345g", "##123456", "#1234567"])("refuses %j", (v) => {
    expect(readHex(v)).toBeNull();
  });
});

describe("colourForm", () => {
  const form = (choice: string, main = "", support = "", page = "") =>
    colourForm.safeParse({ choice, main, support, page });

  it("reads Sunrise, a palette and own colours, and drops what belongs to another choice", () => {
    expect(form("sunrise", "#123456").data).toBeNull();
    expect(form("bordo", "#123456", "nonsense").data).toEqual({ palette: "bordo" });
    expect(form("own", "0F5C6E", " #f3c9a5", " ").data).toEqual({
      main: "#0f5c6e",
      support: "#f3c9a5",
    });
    expect(form("own", "#0f5c6e", "#f3c9a5", "#FFFFFF").data).toEqual({
      main: "#0f5c6e",
      support: "#f3c9a5",
      page: "#ffffff",
    });
  });

  it("stores only what is read back", () => {
    for (const f of [form("bordo"), form("own", "0F5C6E", "F3C9A5", "fff000")])
      expect(readBusinessColours(f.data)).toEqual(f.data);
  });

  it.each([
    ["", "", "", ""],
    ["constructor", "", "", ""],
    ["own", "", "", ""],
    ["own", "#0f5c6e", "", ""],
    ["own", "#0f5c6e", "red", ""],
    ["own", "#0f5c6e", "#f3c9a5", "red"],
  ])("refuses %j %j %j %j", (...fields) => {
    expect(form(...fields).success).toBe(false);
  });
});

describe("businessStyle", () => {
  const all = [
    ...PALETTE_IDS.map((palette) => ({ palette })),
    { main: "#0f5c6e", support: "#f3c9a5", page: "#ffffff" },
  ];

  it.each(all)("%j is colours, shadows and gradients and nothing else", (value) => {
    const text = css(value)!;
    // No way out of the style element, no address to fetch, no import.
    expect(text).not.toMatch(/[<>\\]|url|@import|expression|javascript/i);
    const values = [...text.matchAll(/--[\w-]+:([^;}]+)/g)].map((m) => m[1]);
    expect(values.length).toBeGreaterThan(200);
    for (const v of values)
      expect(v).toMatch(
        /^(?:none|[\s\d.,()/#a-f-]|px|deg|inset|rgb|linear-gradient|grayscale|drop-shadow)+$/,
      );
  });

  it("colours the workspace only, on screens only, in light, dark and dark by device", () => {
    const text = css({ palette: "bordo" })!;
    expect(text.startsWith("@media screen{")).toBe(true);
    const selectors = [...text.matchAll(/(:root[^{]*)\{/g)].map((m) => m[1]);
    expect(selectors).toEqual([
      ':root:has([data-look="sunrise"][data-colours])',
      ':root[data-theme="dark"]:has([data-look="sunrise"][data-colours])',
      ':root:not([data-theme="light"]):has([data-look="sunrise"][data-colours])',
    ]);
    expect(text.match(/\{/g)!.length).toBe(text.match(/\}/g)!.length);
  });

  it("gives the browser's bar the colour of the header", () => {
    const style = businessStyle({ palette: "elite-blue" })!;
    expect(style.bar.light).toMatch(/^#[0-9a-f]{6}$/);
    expect(style.css).toContain(`--header:${style.bar.light};`);
    expect(style.css).toContain(`--header:${style.bar.dark};`);
  });
});
