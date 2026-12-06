import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith(".tsx") && !path.endsWith(".test.tsx") ? [path] : [];
  });
}

// The default Button size is `h-11 sm:h-10`. A caller's `h-16` replaces `h-11` but not `sm:h-10`,
// so the button would shrink from 640px up. Default-size buttons that set a fixed height must set
// it at `sm` too (`h-16 sm:h-16`). `h-auto` is not covered: it is only used with size="sm".
describe("Button height overrides", () => {
  it("repeat a fixed height at sm on default-size buttons", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles("src")) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/<Button\b[^>]*>/g)) {
        const tag = match[0];
        if (/\bsize=/.test(tag)) continue;
        const cls = /className="([^"]*)"/.exec(tag)?.[1] ?? "";
        const height = /(?:^|\s)h-(\d+)(?=\s|$)/.exec(cls);
        if (height && !cls.split(/\s+/).includes(`sm:h-${height[1]}`)) offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
