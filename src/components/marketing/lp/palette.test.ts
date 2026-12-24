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

/** Shape, lettering and logo tokens: the landing keeps the ones all public pages share. */
const SHAPE = /^--(radius|font|logo|button|rim)-/;
const isHex = (v: string | undefined): v is string => /^#[0-9a-f]{6}$/i.test(v ?? "");

describe("landing page palette", () => {
  const sunrise = tokens(block(globals, ':root:has\\(\\[data-look="sunrise"\\]\\)'));
  const publicSite = tokens(block(globals, "(?:^|\\n)\\.brand-navy"));
  const pinned = css ? tokens(block(css, "(?:^|\\n)\\.page")) : new Map<string, string>();
  const get = (name: string) => pinned.get(name) ?? "";

  it("pins every Sunrise colour to exactly its light value", () => {
    const shared = [...pinned.keys()].filter((n) => sunrise.has(n) && !SHAPE.test(n));
    expect(shared.length).toBeGreaterThan(50);
    for (const name of shared) expect(pinned.get(name), name).toBe(sunrise.get(name));
  });

  it("keeps the public site's value for everything Sunrise does not colour", () => {
    // The logo words are written out, so a page's text colours cannot reach them.
    const written = new Map([
      ["--logo-word", "#14263d"], // the public site's text colour in its header
      ["--logo-hub", "#137a71"],
      ["--logo-hub-bright", "#21a397"],
    ]);
    let checked = 0;
    for (const [name, value] of pinned) {
      if (!publicSite.has(name) || (sunrise.has(name) && !SHAPE.test(name))) continue;
      expect(value, name).toBe(publicSite.get(name));
      if (written.has(name)) expect(value, name).toBe(written.get(name));
      checked += 1;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("pins every public token that a dark block overrides", () => {
    const missing = [...darkOverrides()].filter((n) => publicSite.has(n) && !pinned.has(n));
    expect(missing).toEqual([]);
  });

  it("uses only tokens it pins, so a saved dark theme reaches none of them", () => {
    const dir = join(root, "src/components/marketing/lp");
    const own = new Set([...pinned.keys(), "--font-jakarta", "--font-inter"]);
    const all = readdirSync(dir)
      .filter((f) => f.endsWith(".css"))
      .map((f) => readFileSync(join(dir, f), "utf8"))
      .join("\n");
    // Set by a landing rule itself (the hero's photo circle, the phones' rise).
    for (const m of all.matchAll(/(--[\w-]+)\s*:/g)) own.add(m[1]);
    const used = [...all.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(100);
    expect(used.filter((n) => !own.has(n))).toEqual([]);
  });

  it("has no loose colours outside the token block", () => {
    const dir = join(root, "src/components/marketing/lp");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".css"))) {
      const source = readFileSync(join(dir, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      const rules =
        file === "lp.module.css"
          ? source.replace(block(source, "(?:^|\\n)\\.page"), "").replace(/:global[^}]*\}/, "")
          : source;
      expect(rules, file).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    }
  });

  it("paints the ground behind the page in the page's own cream", () => {
    expect(css).toMatch(
      new RegExp(`:global\\(body\\):has\\(\\.page\\) \\{\\s*background: ${get("--background")}`),
    );
  });

  it("keeps text readable (at least 4.5:1)", () => {
    const stops = (name: string) => get(name).match(/#[0-9a-f]{6}/gi) ?? [];
    const pairs: [string, string[]][] = [
      [
        "--foreground",
        ["--background", "--surface", "--sky", "--header", "--box-peach", "--box-cream"],
      ],
      ["--muted-foreground", ["--background", "--surface", "--sky", "--box-peach", "--box-mauve"]],
      ["--accent-text", ["--background", "--surface", "--sky", "--box-peach", "--box-mauve"]],
      ["--success", ["--surface", "--success-tint"]],
      ["--cta-foreground", ["--cta", "--cta-hover", "--ink"]],
      ["--box-mauve", ["--primary", "--primary-hover", "--ink"]], // leads on the plum bands
      ["--accent", ["--ink"]], // "Calmer"
      ["--logo-hub", ["--header", "--background"]],
    ];
    for (const [text, grounds] of pairs)
      for (const ground of grounds) {
        expect(isHex(get(text)) && isHex(get(ground)), `${text} on ${ground}`).toBe(true);
        expect(contrast(get(text), get(ground)), `${text} on ${ground}`).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    expect(stops("--home-band")).toHaveLength(3);
    for (const stop of stops("--home-band")) {
      expect(contrast(get("--foreground"), stop), `text on ${stop}`).toBeGreaterThanOrEqual(4.5);
      // The plum headline words are large text.
      expect(contrast(get("--primary"), stop), `plum on ${stop}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("has no radial glows in any landing stylesheet", () => {
    expect(css.length).toBeGreaterThan(0);
    const dir = join(root, "src/components/marketing/lp");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".css"))) {
      expect(readFileSync(join(dir, file), "utf8"), file).not.toMatch(/radial-gradient/);
    }
  });
});
