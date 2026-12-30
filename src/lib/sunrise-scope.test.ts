import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { mixOver } from "./contrast";

/*
 * Sunrise is the look of the signed-in app (design 2026-12-23, section 8), and its colours are also
 * those of every other page (owner, 24/12/2026), the rota grid and the spa diary included. These
 * checks keep it away from printed pages, the logo and the colours a business picks for its
 * departments.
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
const COLOURS = ':has([data-look="sunrise-colours"])';
/** The app's look and the public pages' colours are one block, so they cannot drift apart. */
const both = (root: string) => `${root}${COLOURS},\n  ${root}${LOOK}`;
const LIGHT = both(":root");
const DARK = both(':root[data-theme="dark"]');
/** The corners and button sizes from before Sunrise: public pages and the rota keep them. */
const SHAPE = `body${COLOURS}:not(${LOOK}),\n  .rota-shape`;
const DEVICE = both(':root:not([data-theme="light"])');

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

  it("leaves the logo and each business's department colours alone", () => {
    for (const name of one(LIGHT).vars.keys()) expect(name).not.toMatch(/^--(dept|logo|font)-/);
  });

  it("colours every rota and diary part, so none keeps its blue (owner, 24/12/2026)", () => {
    const parts = [...today(false).keys()].filter((n) => /^--(rota|meal|diary|leave)\b/.test(n));
    expect(parts.length).toBeGreaterThan(12);
    const wx = ["moon", "cloud-fill", "cloud-stroke", "rain-cloud", "rain", "snow"];
    for (const name of [...parts, ...wx.map((n) => `--wx-${n}`)])
      for (const block of [LIGHT, DARK])
        expect(one(block).vars.get(name), `${block} ${name}`).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("makes those parts only from its own approved colours", () => {
    const part = /^--(rota|meal|diary|leave|wx)\b/;
    const hexes = (names: (n: string) => boolean) =>
      new Set(
        [LIGHT, DARK].flatMap((b) =>
          [...one(b).vars]
            .filter(([n]) => names(n))
            .flatMap(([, v]) => v.toLowerCase().match(/#[0-9a-f]{6}/g) ?? []),
        ),
      );
    const approved = hexes((n) => !part.test(n));
    // The mixes, each of two approved colours: [first, share, second].
    const mixes = [
      ["#0b6b4f", 0.12, "#e1f3e6"], // checked in, light: --success into --success-tint
      ["#9be0b4", 0.25, "#213b2c"], // checked in, dark: the same two
      ["#7d6538", 0.7, "#3f2434"], // breakfast letter, light: gold of dark --strip-3 into --foreground
      ["#7a5a80", 0.5, "#63304f"], // leave, light: mauve of dark --strip-1 and --primary-hover
      ["#40331f", 0.5, "#2a1d26"], // today's column, dark: --box-cream over --surface
    ] as const;
    for (const [a, share, b] of mixes) {
      expect(approved).toContain(a);
      expect(approved).toContain(b);
      approved.add(mixOver(a, b, share));
    }
    // Booked in the spa diary is a peach of its own (owner, 27/12/2026), with its edge and ink.
    for (const c of ["#ffcfb7", "#a8664c", "#e8b69d", "#8f5640", "#2b1219", "#e0352a"])
      approved.add(c);
    for (const value of hexes((n) => part.test(n))) expect(approved).toContain(value);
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

describe("the Sunrise colours on public pages", () => {
  const PUBLIC = [
    "src/app/(auth)/layout.tsx", // sign-in, sign-up, passwords, request access
    "src/app/onboarding/page.tsx",
    "src/app/verify/page.tsx",
    "src/app/invite/[token]/page.tsx",
    "src/app/suspended/[slug]/page.tsx",
    "src/app/not-found.tsx",
    "src/app/demo/demo-frame.tsx",
    "src/app/suspended/[slug]/ended-demo.tsx",
    "src/app/help/layout.tsx",
    "src/components/site/public-shell.tsx", // legal, integrations
    "src/app/admin/layout.tsx",
    "src/app/error.tsx",
    "src/app/global-error.tsx",
    "src/app/kiosk/[token]/page.tsx",
    "src/modules/time/components/kiosk.tsx",
    "src/core/visitor/guest-shell.tsx",
    "src/app/embed/spa/[slug]/page.tsx",
    "src/app/embed/events/[slug]/page.tsx",
  ];

  it("are switched on by exactly these files", () => {
    const users = readdirSync(join(process.cwd(), "src"), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => join("src", f))
      .filter((f) => read(f).includes('data-look="sunrise-colours"'));
    expect(users.sort()).toEqual([...PUBLIC].sort());
  });

  it("leave no page without Sunrise except the redirects", () => {
    const pages = readdirSync(join(process.cwd(), "src/app"), { recursive: true, encoding: "utf8" })
      .filter((f) => /(^|\/)page\.tsx$/.test(f))
      .map((f) => join("src/app", f));
    const marked = (f: string) =>
      /data-look=|PublicShell|GuestShell|DemoFrame|<LandingPage|lp\//.test(read(f));
    const covered = (page: string) => {
      const parts = page.split("/");
      if (marked(page)) return true;
      for (let i = parts.length - 1; i > 1; i--) {
        const layout = [...parts.slice(0, i), "layout.tsx"].join("/");
        if (existsSync(join(process.cwd(), layout)) && marked(layout)) return true;
      }
      return false;
    };
    // These two only send the person on; they never draw anything.
    expect(pages.filter((f) => !covered(f)).sort()).toEqual([
      "src/app/app/page.tsx",
      "src/app/clock/[code]/page.tsx",
    ]);
  });

  it("change no corner or button size: each one goes back to today's value", () => {
    const back = one(SHAPE).vars;
    const shape = [...one(LIGHT).vars.keys()].filter((n) =>
      /^--(radius|button)-|^--(font|leading)/.test(n),
    );
    expect(shape.length).toBeGreaterThan(10);
    expect([...back.keys()].sort()).toEqual(shape.sort());
    for (const name of shape) expect(back.get(name), name).toBe(today(false).get(name));
  });

  it("take the parts only these pages have from Sunrise's own values", () => {
    const own = one(`:root${COLOURS}`).vars;
    const sunrise = one(LIGHT).vars;
    expect(own.get("--panel")).toBe(sunrise.get("--ink"));
    expect(own.get("--panel-foreground")).toBe(sunrise.get("--ink-foreground"));
    expect(own.get("--marker")).toBe(sunrise.get("--primary"));
    expect(own.get("--marker-foreground")).toBe(sunrise.get("--primary-foreground"));
    expect(sunrise.get("--accent")).toBe("#f2b79a");
    expect(own.get("--panel-glow")).toBe("rgb(242 183 154 / 0.3)"); // the same colour
    // The lines are the rose --highlight, not the peach: peach crossings behind words are too light.
    const allowed = ["--ink", "--primary-hover", "--highlight"].map((n) => sunrise.get(n));
    const lines = readFileSync(join(process.cwd(), "public/auth/panel-lines-sunrise.svg"), "utf8");
    const used = new Set(lines.toLowerCase().match(/#[0-9a-f]{6}/g));
    expect([...used].sort()).toEqual([...allowed].sort());
  });

  it("reach .brand-navy pages: its own colours are for paper only", () => {
    const sunrise = one(LIGHT).vars;
    const rulesFor = rules.filter((r) => /(^|\s)\.brand-navy$/.test(r.selector));
    expect(rulesFor).toHaveLength(4);
    for (const r of rulesFor) {
      const colours = [...r.vars.keys()].filter((n) => sunrise.has(n) && !n.startsWith("--radius"));
      if (r.at.includes("@media print")) expect(colours.length).toBeGreaterThan(30);
      else expect(colours, `${r.at} ${r.selector}`).toEqual([]);
    }
  });
});

describe(".rota-shape", () => {
  it("keeps the rota's corners and button sizes, and holds no colour", () => {
    const shape = one(SHAPE).vars;
    for (const name of shape.keys()) expect(name).toMatch(/^--(radius|button)-/);
    for (const r of rules.filter((r) => /\.rota-shape(?! \*)/.test(r.selector)))
      for (const name of r.vars.keys()) expect(name, r.selector).toMatch(/^--(radius|button)-/);
    expect(css).not.toContain("rota-classic");
  });

  it("is on every rota view", () => {
    for (const file of [
      "src/modules/rota/components/rota-board.tsx",
      "src/modules/rota/components/day-view.tsx",
      "src/modules/rota/components/day-agenda.tsx",
      "src/modules/rota/components/staffing-chart.tsx",
      "src/app/app/[orgSlug]/rota/range/page.tsx",
    ])
      expect(read(file), file).toContain("rota-shape");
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

  it("keeps its colours on help, legal, integrations and demo", () => {
    const words = (selector: string) =>
      rules
        .filter((x) => x.selector === selector && x.vars.has("--logo-hub"))
        .map((x) => ["word", "hub", "hub-bright"].map((n) => x.vars.get(`--logo-${n}`)));
    expect(words(".brand-navy")).toEqual([["#14263d", "#137a71", "#21a397"]]);
    const dark = [["#eaf3fb", "#3cc2b6", "#1c9b91"]];
    expect(words(':root[data-theme="dark"] .brand-navy')).toEqual(dark);
    expect(words(':root:not([data-theme="light"]) .brand-navy')).toEqual(dark);
  });
});
