import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A plain value (a list, a class name) exported from a "use client" file is only a reference on
 * the server: reading it there crashes the page in production, or quietly loses the value. Only
 * components may cross that line; values belong in a shared file.
 */
const root = process.cwd();

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

const text = new Map(sources(join(root, "src")).map((p) => [p, readFileSync(p, "utf8")]));
const isClient = (path: string) => /^\s*["']use client["']/.test(text.get(path) ?? "");

function resolve(from: string, spec: string): string | null {
  const base = spec.startsWith("@/")
    ? join(root, "src", spec.slice(2))
    : spec.startsWith(".")
      ? normalize(join(dirname(from), spec))
      : null;
  if (!base) return null;
  return [`${base}.tsx`, `${base}.ts`, join(base, "index.ts")].find((p) => existsSync(p)) ?? null;
}

/** Names of the values (not functions, components or types) a client file exports. */
function plainValues(path: string): Set<string> {
  const names = new Set<string>();
  for (const m of (text.get(path) ?? "").matchAll(
    /export const (\w+)(?::[^=]+)?\s*=\s*(?!(?:async\s*)?\(|function|(?:React\.)?(?:memo|forwardRef|dynamic|lazy|createContext)\b)/g,
  ))
    names.add(m[1]);
  return names;
}

describe("values exported from client files", () => {
  it("are never read by a server file", () => {
    const found: string[] = [];
    for (const [path, source] of text) {
      if (isClient(path)) continue;
      for (const m of source.matchAll(/import\s+(?!type\b)([\s\S]*?)\s+from\s+["']([^"']+)["']/g)) {
        const target = resolve(path, m[2]);
        if (!target || !isClient(target)) continue;
        const values = plainValues(target);
        for (const name of m[1].match(/\{([\s\S]*)\}/)?.[1].split(",") ?? []) {
          const id = name.trim().split(/\s+as\s+/)[0];
          if (values.has(id)) found.push(`${relative(root, path)} reads ${id}`);
        }
      }
    }
    expect(found).toEqual([]);
  });
});
