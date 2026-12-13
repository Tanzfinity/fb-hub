import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const root = process.cwd();
const cssPath = join(root, "src/components/marketing/lp/lp.module.css");
const globals = readFileSync(join(root, "src/app/globals.css"), "utf8");
const css = existsSync(cssPath) ? readFileSync(cssPath, "utf8") : "";

function block(source: string, selectorPattern: string): string {
  const match = new RegExp(`${selectorPattern}\\s*\\{([^}]*)\\}`).exec(source);
  if (!match) throw new Error(`No block for ${selectorPattern}`);
  return match[1];
}

function tokens(body: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of body.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    map.set(m[1], m[2].replace(/\s+/g, " ").trim());
  }
  return map;
}

function darkOverrides(): Set<string> {
  const names = new Set<string>();
  const re = /(?:\.dark|\[data-theme="dark"\]|prefers-color-scheme:\s*dark)[^{]*\{/g;
  for (const m of globals.matchAll(re)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (i < globals.length && depth > 0) {
      if (globals[i] === "{") depth += 1;
      if (globals[i] === "}") depth -= 1;
      i += 1;
    }
    for (const name of tokens(globals.slice(start, i - 1)).keys()) names.add(name);
  }
  return names;
}

function luminance(hex: string): number {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(n.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const LP = {
  "--lp-sky": "#DDEFF9",
  "--lp-mist": "#EAF5FC",
  "--lp-navy": "#14263D",
  "--lp-ink": "#22364F",
  "--lp-muted": "#52657C",
  "--lp-blue": "#1F6BB8",
  "--lp-teal": "#0E9F8E",
  "--lp-cta": "#0A7266",
  "--lp-line": "#CFE5F5",
};

describe("landing page palette", () => {
  const light = tokens(block(globals, "(?:^|\\n)\\.brand-navy"));
  const pinned = css ? tokens(block(css, "(?:^|\\n)\\.page")) : new Map<string, string>();

  it("pins every light token to exactly its light value", () => {
    expect(pinned.size).toBeGreaterThan(20);
    for (const [name, value] of pinned) {
      if (!light.has(name)) continue;
      expect(value, name).toBe(light.get(name));
    }
  });

  it("pins every token that a dark block overrides", () => {
    const missing = [...darkOverrides()].filter((n) => light.has(n) && !pinned.has(n));
    expect(missing).toEqual([]);
  });

  it("declares the approved landing colours", () => {
    for (const [name, value] of Object.entries(LP))
      expect(pinned.get(name)?.toLowerCase(), name).toBe(value.toLowerCase());
  });

  it("keeps text readable (at least 4.5:1)", () => {
    for (const text of [LP["--lp-navy"], LP["--lp-ink"], LP["--lp-muted"]]) {
      for (const bg of ["#FFFFFF", LP["--lp-mist"], LP["--lp-sky"]]) {
        expect(contrast(text, bg), `${text} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast("#FFFFFF", LP["--lp-cta"])).toBeGreaterThanOrEqual(4.5);
  });

  it("has no radial glows in any landing stylesheet", () => {
    expect(css.length).toBeGreaterThan(0);
    const dir = join(root, "src/components/marketing/lp");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".css"))) {
      expect(readFileSync(join(dir, file), "utf8"), file).not.toMatch(/radial-gradient/);
    }
  });
});
