import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio, mixOver } from "@/lib/contrast";

/*
 * Soft 3D on the computer app (owner, 27/12/2026): some cards, the charts, the rota and the spa
 * diary. Phones and printed pages keep the flat look, so every rule is for screens from 768 px.
 */
const read = (f: string) =>
  readFileSync(join(process.cwd(), f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const css = read("src/app/raised.css");

type Rule = { selector: string; at: string[]; body: string };
const rules: Rule[] = [];
{
  const stack: { prelude: string; open: number }[] = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{") {
      stack.push({ prelude: css.slice(start, i).replace(/\s+/g, " ").trim(), open: i + 1 });
      start = i + 1;
    } else if (css[i] === "}") {
      const top = stack.pop()!;
      const body = css.slice(top.open, i);
      if (!body.includes("{"))
        rules.push({ selector: top.prelude, at: stack.map((s) => s.prelude), body });
      start = i + 1;
    }
  }
}
const vars = (r: Rule) =>
  [...r.body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(
    (m) => [m[1], m[2].replace(/\s+/g, " ").trim()] as const,
  );

/** Commas outside brackets. */
const parts = (value: string) => {
  let depth = 0;
  const out = [""];
  for (const c of value) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) out.push("");
    else out[out.length - 1] += c;
  }
  return out.map((p) => p.trim());
};

describe("the raised layer", () => {
  it("lifts only cards that open something, and keeps the pointer on them", () => {
    const lifted = rules.filter(
      (r) => /data-lift\]/.test(r.selector) && /:(hover|active)(?!.*::after)/.test(r.selector),
    );
    const live = lifted.filter((r) => !r.at.some((a) => /prefers-contrast: more/.test(a)));
    expect(live.length).toBeGreaterThan(3);
    for (const r of live) expect(r.selector).toContain(":is(a, :has(a))");
    expect(css).not.toContain("[data-figure]");
  });

  it("never raises a box inside a raised box or a window", () => {
    expect(rules.some((r) => r.selector.includes(":is([data-raised], dialog) [data-raised]"))).toBe(
      true,
    );
  });

  it("is only for screens from 768 px, so phones and print keep their look", () => {
    expect(rules.length).toBeGreaterThan(5);
    for (const r of rules) expect(r.at[0], r.selector).toBe("@media screen and (min-width: 48rem)");
  });

  it("has two identical dark blocks", () => {
    const dark = rules.filter((r) => /data-theme="dark"/.test(r.selector) && vars(r).length);
    const system = rules.filter((r) => r.at.some((a) => /prefers-color-scheme: dark/.test(a)));
    expect(dark.length).toBeGreaterThan(0);
    const strip = (r: Rule) =>
      r.selector.replaceAll(':root:not([data-theme="light"])', ':root[data-theme="dark"]');
    expect(system.map((r) => [strip(r), vars(r)])).toEqual(dark.map((r) => [r.selector, vars(r)]));
  });

  it("stays light: no blur, no tilt, and at most two shadows outside an element", () => {
    expect(css).not.toMatch(/backdrop-filter|perspective|rotate|skew|filter:/);
    for (const r of rules)
      for (const m of r.body.matchAll(/box-shadow\s*:\s*([^;]+);/g))
        expect(
          parts(m[1]).filter((s) => !/\binset\b|^none$/.test(s)).length,
          r.selector,
        ).toBeLessThanOrEqual(2);
  });

  it("moves only for people who have not asked for less movement", () => {
    const moving = rules.filter((r) => /\b(transform|translate|transition)\s*:/.test(r.body));
    expect(moving.length).toBeGreaterThan(0);
    for (const r of moving)
      expect(
        r.at.some((a) => /prefers-reduced-motion: no-preference/.test(a)),
        r.selector,
      ).toBe(true);
  });

  it("is gone for more contrast and forced colours", () => {
    const plain = rules.filter((r) => r.at.some((a) => /prefers-contrast: more/.test(a)));
    expect(plain.length).toBeGreaterThan(0);
    for (const r of plain) expect(r.at.some((a) => /forced-colors: active/.test(a))).toBe(true);
    const off = plain.map((r) => r.selector).join(" ");
    for (const hook of ["[data-raised]", "[data-bar3d]", "[data-reports]", "[data-lift]"])
      expect(off).toContain(hook);
    // Under the pointer and pressed as well: those rules are stronger than the plain hook.
    for (const state of [":hover", ":active"])
      expect(off).toContain(`[data-lift]:is(a, :has(a))${state}`);
  });
});

/* A report card fades from its group's strip colour to the surface; its words sit on both. */
const globals = read("src/app/globals.css");
const block = (start: string) => {
  const from = globals.indexOf(start);
  expect(from, start).toBeGreaterThan(-1);
  return new Map(
    [
      ...globals
        .slice(from, globals.indexOf("}", from))
        .matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi),
    ].map((m) => [m[1], m[2]]),
  );
};
describe.each([
  ["light", ':root:has([data-look="sunrise"]) {'],
  ["dark", ':root[data-theme="dark"]:has([data-look="sunrise"]) {'],
])("words on a report card and a figure card (%s)", (_n, start) => {
  const t = block(start);
  it.each(["peach", "mauve", "cream"])("%s: 4.5:1 or more", (tone) => {
    for (const bg of [t.get(`--box-${tone}`)!, t.get("--surface")!])
      for (const ink of ["--foreground", "--muted-foreground", "--danger-text", "--success"])
        expect(contrastRatio(t.get(ink)!, bg), ink).toBeGreaterThanOrEqual(4.5);
    expect(mixOver(t.get(`--box-${tone}`)!, t.get("--surface")!, 0.35)).toMatch(/^#/);
  });
});

/*
 * The rota's blocks (approved 27/12/2026): each of the nine department colours has a lit top, a
 * shaded bottom, a dark edge, a light line, its words' colour, an icon colour and a pale band.
 */
const DEPTS = ["teal", "blue", "violet", "pink", "red", "orange", "amber", "green", "slate"];
const PARTS = ["top", "bottom", "edge", "ink", "light", "mark", "band"] as const;
/** How different two colours look: distance in OKLab, times 100. */
const difference = (a: string, b: string) => {
  const lab = (hex: string) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  const [x, y] = [lab(a), lab(b)];
  return 100 * Math.hypot(...x.map((v, i) => v - y[i]));
};

describe.each([
  ["light", ":root ", ':root:has([data-look="sunrise"]) {'],
  ["dark", ':root[data-theme="dark"] ', ':root[data-theme="dark"]:has([data-look="sunrise"]) {'],
])("the rota's block colours (%s)", (theme, root, start) => {
  const page = block(start);
  const colour = (dept: string) => {
    const found = rules.filter((r) => r.selector === `${root}.dept-${dept}`);
    expect(found, dept).toHaveLength(1);
    const v = new Map(vars(found[0]));
    return Object.fromEntries(
      PARTS.map((p) => {
        expect(v.get(`--block-${p}`), `${dept} ${p}`).toMatch(/^#[0-9a-f]{6}$/);
        return [p, v.get(`--block-${p}`)!];
      }),
    ) as Record<(typeof PARTS)[number], string>;
  };

  it.each(DEPTS)("%s: words at least 4.5:1 on the block, its tab and its band", (d) => {
    const c = colour(d);
    for (const bg of [c.top, c.bottom, c.mark])
      expect(contrastRatio(c.ink, bg)).toBeGreaterThanOrEqual(4.5);
    // A draft's words sit on the band.
    expect(contrastRatio(page.get("--foreground")!, c.band)).toBeGreaterThanOrEqual(4.5);
  });

  // On the dark page the edge is a shadow; the lit face and the light line set a block apart.
  it.each(DEPTS)("%s: the block stands out 3:1 from the page, today's column and the band", (d) => {
    const c = colour(d);
    const outline = theme === "light" ? c.edge : c.top;
    for (const bg of [page.get("--surface")!, page.get("--rota-today")!])
      expect(contrastRatio(outline, bg)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(theme === "light" ? c.edge : c.light, c.band)).toBeGreaterThanOrEqual(3);
  });

  it("any two colours can be told apart", () => {
    const marks = DEPTS.map((d) => colour(d).mark);
    for (let a = 0; a < marks.length; a++)
      for (let b = a + 1; b < marks.length; b++)
        expect(difference(marks[a], marks[b]), `${DEPTS[a]} ${DEPTS[b]}`).toBeGreaterThan(10);
  });
});

describe("the rota's blocks", () => {
  it("rings never hide the keyboard focus", () => {
    const ringed = rules.filter(
      (r) =>
        /\.block-3d/.test(r.selector) &&
        !/data-dragging/.test(r.selector) &&
        /\boutline\s*:/.test(r.body),
    );
    expect(ringed.length).toBeGreaterThan(0);
    for (const r of ringed) expect(r.selector).toContain(":focus-visible");
  });

  it("show the keyboard focus themselves: their shadow covers the button's own ring", () => {
    const focus = rules.filter((r) => r.selector === ":root .block-3d:focus-visible");
    expect(focus).toHaveLength(1);
    expect(focus[0].body).toMatch(/outline: 3px solid var\(--ring\)/);
  });

  it("lose their light and shade for more contrast and forced colours", () => {
    const off = rules
      .filter((r) => r.at.some((a) => /prefers-contrast: more/.test(a)))
      .map((r) => r.selector)
      .join(" ");
    for (const hook of [".block-3d", ".block-3d-changed", ".dept-tab", ".rota-off", ".rota-raised"])
      expect(off).toContain(hook);
  });

  it("the diary's blocks go back to their flat look, not to one plain look for every state", () => {
    const off = rules.filter(
      (r) =>
        r.selector.startsWith(":root .block-3d-inset,") &&
        r.at.some((a) => /contrast: more/.test(a)),
    );
    expect(off).toHaveLength(1);
    for (const p of ["border-color", "background", "color"])
      expect(off[0].body).toMatch(new RegExp(`(^|\\s)${p}: revert-layer`));
    expect(off[0].body).toContain("box-shadow: none");
    // The key's small ones too: their own rule is stronger.
    expect(off[0].selector).toContain(":root .block-3d-inset.block-3d-small");
    // Forced colours paint every edge alike: a clash there has a second line.
    const clash = rules.filter(
      (r) => /block-3d-clash/.test(r.selector) && r.at.at(-1) === "@media (forced-colors: active)",
    );
    expect(clash.map((r) => r.body).join()).toMatch(/outline: 2px solid/);
  });

  it("keeps the table's square cells inside the rounded card", () => {
    expect(css).toMatch(/\.rota-raised > :first-child \{[^}]*border-top-left-radius: inherit/);
    expect(css).toMatch(/\.rota-raised > :last-child \{[^}]*border-bottom-left-radius: inherit/);
  });
});
