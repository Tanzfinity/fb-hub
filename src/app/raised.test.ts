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
