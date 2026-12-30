import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Print and poster pages (the allergen chart, rota print, clock-in poster, event function
 * sheet) must print on white paper with dark text, even when the person uses the dark theme.
 * The dark token blocks are therefore screen-only, so in print the light `:root` values apply.
 */
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

type Rule = { selectors: string[]; body: string; atRules: string[]; order: number };

/** Every plain style rule in the stylesheet, with the at-rules that enclose it. */
function rules(): Rule[] {
  const out: Rule[] = [];
  const stack: { prelude: string; open: number }[] = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === "{") {
      stack.push({ prelude: css.slice(start, i).trim(), open: i + 1 });
      start = i + 1;
    } else if (c === "}") {
      const top = stack.pop()!;
      if (!top.prelude.startsWith("@") && !css.slice(top.open, i).includes("{")) {
        out.push({
          selectors: top.prelude.split(",").map((s) => s.trim()),
          body: css.slice(top.open, i),
          atRules: stack.map((s) => s.prelude).filter((p) => p.startsWith("@")),
          order: out.length,
        });
      }
      start = i + 1;
    } else if (c === ";") start = i + 1;
  }
  return out;
}

const vars = (body: string) =>
  new Map([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

type Env = { media: "screen" | "print"; prefersDark: boolean; theme: "dark" | "light" | null };

/** Whether a `@media` prelude matches. Unknown features fail the test rather than guess. */
function mediaMatches(prelude: string, env: Env): boolean {
  const query = prelude.replace(/^@media\s+/, "");
  return query.split(/\s+and\s+/).every((part) => {
    const p = part.trim();
    if (p === "all") return true;
    if (p === "screen" || p === "print") return p === env.media;
    if (p === "(prefers-color-scheme: dark)") return env.prefersDark;
    if (/^\(width\s*>=/.test(p)) return true;
    if (p === "(prefers-reduced-motion: reduce)") return false;
    // The crystal-glass fallback only removes decoration; it sets no theme tokens.
    if (p === "(prefers-contrast: more), (forced-colors: active)") return false;
    // The browser draws its own drop-down arrow there; it sets no theme tokens either.
    if (p === "(forced-colors: active)") return false;
    // The see-through phone bar; it sets no theme tokens and never prints.
    if (p.startsWith("not ((prefers-reduced-transparency: reduce)")) return true;
    throw new Error(`Unknown media feature in test: ${p}`);
  });
}

/** The `:root` selectors this test understands, with their specificity (classes/attributes). */
function rootSelectorWeight(selector: string, env: Env): number | null {
  if (selector === ":root") return 1;
  if (selector === ':root[data-theme="dark"]') return env.theme === "dark" ? 2 : null;
  if (selector === ':root:not([data-theme="light"])') return env.theme !== "light" ? 2 : null;
  return null;
}

/** The custom properties on `<html>` for a medium, colour preference and theme switch. */
function rootTokens(env: Env): Map<string, string> {
  const hits: { weight: number; order: number; body: string }[] = [];
  for (const rule of rules()) {
    const media = rule.atRules.filter((a) => a.startsWith("@media"));
    if (!media.every((m) => mediaMatches(m, env))) continue;
    const weights = rule.selectors
      .map((s) => rootSelectorWeight(s, env))
      .filter((w): w is number => w !== null);
    if (weights.length)
      hits.push({ weight: Math.max(...weights), order: rule.order, body: rule.body });
  }
  hits.sort((a, b) => a.weight - b.weight || a.order - b.order);
  const tokens = new Map<string, string>();
  for (const h of hits) {
    for (const [k, v] of vars(h.body)) tokens.set(k, v);
    const scheme = /(?:^|[\s;])color-scheme:\s*(\w+)/.exec(h.body);
    if (scheme) tokens.set("color-scheme", scheme[1]);
  }
  return tokens;
}

const lightRoot = vars(/(?:^|\n):root\s*\{([^}]*)\}/.exec(css)![1]);
const darkOverrides = [
  ...vars(
    rules().find((r) => r.selectors.includes(':root[data-theme="dark"]') && r.atRules.length === 1)!
      .body,
  ).keys(),
];

describe("print views keep light colours in dark mode", () => {
  it("the test's cascade model sees the dark theme on screen", () => {
    const screen = rootTokens({ media: "screen", prefersDark: true, theme: "dark" });
    expect(screen.get("--surface")).toBe("#132a42");
    expect(screen.get("--surface")).not.toBe(lightRoot.get("--surface"));
    expect(darkOverrides.length).toBeGreaterThan(40);
  });

  it.each([
    ["a dark-theme switch", { media: "print", prefersDark: true, theme: "dark" }],
    ["a dark system setting", { media: "print", prefersDark: true, theme: null }],
    ["the light theme", { media: "print", prefersDark: false, theme: "light" }],
  ] as const)("in print with %s, every theme token resets to its light value", (_name, env) => {
    const print = rootTokens(env);
    expect(print.get("--surface")).toBe("#ffffff");
    expect(print.get("--foreground")).toBe("#14263d");
    for (const name of darkOverrides) expect(print.get(name), name).toBe(lightRoot.get(name));
  });

  it("the browser draws date icons, tick boxes, lists and scrollbars in the theme of the page, and light on paper", () => {
    for (const prefersDark of [true, false])
      for (const theme of ["light", "dark", null] as const) {
        const dark = theme === "dark" || (theme === null && prefersDark);
        const on = (media: "screen" | "print") =>
          rootTokens({ media, prefersDark, theme }).get("color-scheme");
        expect(on("screen"), `${theme} ${prefersDark}`).toBe(dark ? "dark" : "light");
        expect(on("print"), `${theme} ${prefersDark}`).toBe("light");
      }
  });

  it("every dark theme block applies on screens only", () => {
    const dark = rules().filter((r) =>
      r.selectors.some((s) => /data-theme="dark"|:not\(\[data-theme="light"\]\)/.test(s)),
    );
    expect(dark.length).toBeGreaterThanOrEqual(4);
    for (const r of dark)
      expect(
        r.atRules.some((a) => /^@media\s+screen\b/.test(a)),
        r.selectors.join(", "),
      ).toBe(true);
  });

  it("the on-screen paper preview restates the light value of every token the dark theme changes", () => {
    const paper = rules().find((r) => r.selectors.includes(".paper"))!;
    expect(paper.atRules).toEqual(["@layer components"]);
    const values = vars(paper.body);
    for (const name of [...darkOverrides, "--ring"]) expect(values.has(name), name).toBe(true);
    for (const [name, value] of values) expect(value, name).toBe(lightRoot.get(name));
  });

  it.each([
    "src/app/app/[orgSlug]/events/[eventId]/sheet/page.tsx",
    "src/modules/events/components/issued-sheet.tsx",
    "src/app/app/[orgSlug]/allergens/chart/page.tsx",
    "src/app/app/[orgSlug]/rota/print/page.tsx",
    "src/app/app/[orgSlug]/rota/clocking/poster/page.tsx",
  ])("%s colours come from tokens only, so print gets the light ones", (file) => {
    const src = readFileSync(join(process.cwd(), file), "utf8");
    expect(src).not.toMatch(/\b(bg|text|border)-(white|black)\b/);
    expect(src).not.toMatch(/\bdark:/);
    expect(src).not.toMatch(/className="[^"]*#[0-9a-f]{3,6}/i);
  });

  it("light tokens stay unconditional, so print gets them", () => {
    const first = rules().find((r) => r.selectors.length === 1 && r.selectors[0] === ":root")!;
    expect(first.atRules).toEqual([]);
  });
});
