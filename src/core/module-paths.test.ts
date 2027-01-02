import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { modulesOfPath } from "./module-paths";

const ROOT = path.join(process.cwd(), "src/app/app/[orgSlug]");
const pages = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return pages(full);
    return name === "page.tsx" ? [full] : [];
  });

describe("the modules of an address", () => {
  const guarded = pages(ROOT).flatMap((file) => {
    const needs = [...readFileSync(file, "utf8").matchAll(/requireModule\(\w+, "(\w+)"\)/g)];
    return needs.length
      ? [[path.relative(ROOT, path.dirname(file)), needs.map((m) => m[1]!)] as const]
      : [];
  });

  it("finds the pages", () => expect(guarded.length).toBeGreaterThan(100));

  it.each(guarded)("/%s", (route, needs) => {
    for (const key of needs) expect(modulesOfPath(`/${route}`)).toContain(key);
  });

  it("is the same whatever the record", () => {
    expect(modulesOfPath("/stock/items/1")).toEqual(modulesOfPath("/stock/items/2"));
  });

  it("names none for a page every business has, or an address like a module's", () => {
    for (const p of ["", "/me", "/settings/modules", "/reports", "/stocks"])
      expect(modulesOfPath(p)).toEqual([]);
  });
});
