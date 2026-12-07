import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const root = process.cwd();
const globals = readFileSync(join(root, "src/app/globals.css"), "utf8");
const landing = readFileSync(join(root, "src/components/marketing/landing.module.css"), "utf8");

/** Returns the body of the first `selector { ... }` block (no nested braces), or throws. */
function block(css: string, selectorPattern: string, from = 0): string {
  const match = new RegExp(`${selectorPattern}\\s*\\{([^}]*)\\}`).exec(css.slice(from));
  if (!match) throw new Error(`No block for ${selectorPattern}`);
  return match[1];
}

function tokens(body: string): Map<string, string> {
  const withoutComments = body.replace(/\/\*[\s\S]*?\*\//g, "");
  const map = new Map<string, string>();
  for (const m of withoutComments.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    map.set(m[1], m[2].replace(/\s+/g, " ").trim());
  }
  return map;
}

const light = tokens(block(globals, "(?:^|\\n)\\.brand-navy"));
const pinned = tokens(block(landing, "(?:^|\\n)\\.page"));

/** Every `--token` declared inside any dark-theme block of globals.css. */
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

describe("landing page palette pins", () => {
  it("reads both blocks", () => {
    expect(light.size).toBeGreaterThan(20);
    expect(pinned.size).toBeGreaterThan(20);
  });

  it("pins every light token to exactly its light value", () => {
    for (const [name, value] of pinned) {
      if (!light.has(name)) continue; // page-only variables such as --header-h
      expect(value, name).toBe(light.get(name));
    }
  });

  it("pins every token that a dark block overrides", () => {
    const overrides = [...darkOverrides()].filter((name) => light.has(name));
    expect(overrides.length).toBeGreaterThan(10);
    const missing = overrides.filter((name) => !pinned.has(name));
    expect(missing).toEqual([]);
  });
});
