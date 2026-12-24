import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Sunrise is the look of the signed-in app only (design 2026-12-23, section 8). These checks keep
 * it away from public pages, printed pages, the logo and the rota's own colours.
 */
const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");
const css = read("src/app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");

type Rule = { selector: string; at: string[]; vars: Map<string, string> };
const rules: Rule[] = [];
{
  const stack: { prelude: string; open: number }[] = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{") {
      stack.push({ prelude: css.slice(start, i).trim(), open: i + 1 });
      start = i + 1;
    } else if (css[i] === "}") {
      const top = stack.pop()!;
      const body = css.slice(top.open, i);
      if (!body.includes("{"))
        rules.push({
          selector: top.prelude,
          at: stack.map((s) => s.prelude),
          vars: new Map(
            [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [
              m[1],
              m[2].replace(/\s+/g, " ").trim(),
            ]),
          ),
        });
      start = i + 1;
    } else if (css[i] === ";") start = i + 1;
  }
}
const one = (selector: string) => {
  const found = rules.filter((r) => r.selector === selector);
  expect(found, selector).toHaveLength(1);
  return found[0];
};
/** Every `:root` and `@theme` value outside Sunrise, merged as the page would. */
const today = (dark: boolean) => {
  const wanted = [":root", "@theme", ...(dark ? [':root[data-theme="dark"]'] : [])];
  return new Map(
    wanted.flatMap((w) => rules.filter((r) => r.selector === w).flatMap((r) => [...r.vars])),
  );
};

const LOOK = ':has([data-look="sunrise"])';
const LIGHT = `:root${LOOK}`;
const DARK = `:root[data-theme="dark"]${LOOK}`;
const DEVICE = `:root:not([data-theme="light"])${LOOK}`;

describe("the Sunrise layer", () => {
  it("has two identical dark blocks", () => {
    expect([...one(DEVICE).vars]).toEqual([...one(DARK).vars]);
  });

  it("gives every light value a dark one", () => {
    expect([...one(DARK).vars.keys()].sort()).toEqual([...one(LIGHT).vars.keys()].sort());
  });

  it("sits only on screens, so printed pages do not change", () => {
    for (const r of rules.filter((r) => r.selector.includes("data-look")))
      expect(
        r.at.some((a) => /^@media\s+screen\b/.test(a)),
        r.selector,
      ).toBe(true);
  });

  it("is set only while its marker is on the page", () => {
    const value = one(LIGHT).vars.get("--background");
    for (const r of rules)
      if (r.vars.get("--background") === value) expect(r.selector).toContain("data-look");
  });

  it("leaves department, weather, meal, diary and logo colours alone", () => {
    for (const name of one(LIGHT).vars.keys())
      expect(name).not.toMatch(/^--(dept|wx|meal|rota|diary|logo|font)-/);
  });

  it("is switched on by the workspace and both account pages, and by nothing else", () => {
    for (const file of [
      "src/app/app/[orgSlug]/layout.tsx",
      "src/app/account/security/page.tsx",
      "src/app/account/terms/page.tsx",
    ])
      expect(read(file), file).toContain('data-look="sunrise"');
  });
});

describe(".rota-classic", () => {
  it("puts back today's value, light and dark, for each token Sunrise changes", () => {
    expect(today(false).size).toBeGreaterThan(50);
    const light = one(".rota-classic").vars;
    const forced = one(':root[data-theme="dark"] .rota-classic').vars;
    const device = one(':root:not([data-theme="light"]) .rota-classic').vars;
    expect([...device]).toEqual([...forced]);
    const [l, d] = [today(false), today(true)];
    // New tokens have no colours of their own outside Sunrise, and no rota view uses them.
    const own =
      /^--(header|header-foreground|home-band|box-\w+|count|count-foreground|search-hint)$/;
    for (const name of one(LIGHT).vars.keys()) {
      if (own.test(name)) continue;
      expect(light.get(name), name).toBe(l.get(name));
      expect(forced.get(name) ?? light.get(name), name).toBe(d.get(name));
    }
  });

  it("is on every rota view", () => {
    for (const file of [
      "src/modules/rota/components/rota-board.tsx",
      "src/modules/rota/components/day-view.tsx",
      "src/modules/rota/components/day-agenda.tsx",
      "src/modules/rota/components/staffing-chart.tsx",
      "src/modules/rota/components/today-rota-panel.tsx",
      "src/app/app/[orgSlug]/rota/range/page.tsx",
    ])
      expect(read(file), file).toContain("rota-classic");
  });
});

describe("the logo", () => {
  it("has its own word colours, so no look can change them", () => {
    const logo = read("src/components/brand/logo.tsx");
    expect(logo).not.toMatch(/text-accent/);
    expect(today(false).get("--logo-word")).toBe("#14263d");
    expect(today(false).get("--logo-hub")).toBe("#1c64ad");
    expect(today(true).get("--logo-word")).toBe("#eaf3fb");
    expect(today(true).get("--logo-hub")).toBe("#7cbcf5");
  });
});
