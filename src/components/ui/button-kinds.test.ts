import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Owner, 01/01/2027: the main button of a page looks the same everywhere (the business's main
 * colour) and Download is the plain second button everywhere.
 */
const files = ["src/app/app", "src/modules"].flatMap((dir) =>
  readdirSync(join(process.cwd(), dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
    .map((f) => [join(dir, f), readFileSync(join(process.cwd(), dir, f), "utf8")] as const),
);

describe("the two kinds of button", () => {
  it("a button that downloads a file is the plain second button", () => {
    let seen = 0;
    for (const [file, text] of files)
      for (const [all, props] of text.matchAll(/<Button\b([^>]*)>\s*<a\b[^>]*?\sdownload\b/g)) {
        seen += 1;
        expect(props, `${file}: ${all}`).toContain('variant="secondary"');
      }
    expect(seen).toBeGreaterThan(5);
  });

  it("a button that opens a list of files is the plain second button too", () => {
    let seen = 0;
    for (const [file, text] of files)
      for (const [all] of text.matchAll(/<summary\b(?:(?!<\/summary>)[\s\S])*\("download"\)/g)) {
        seen += 1;
        expect(all, file).toMatch(/variant: "secondary"|\bBUTTON\b/);
      }
    expect(seen).toBe(3);
  });

  // A picked day or view ("is it this one? then filled") is a state, not a main button.
  it("no button is painted by hand in a main colour: `Button` has it", () => {
    for (const [file, text] of files)
      for (const [all] of text.matchAll(/<(?:button|Link|summary)\b(?:(?!\/?>\s)[\s\S])*/g))
        expect(all, file).not.toMatch(
          /(?<!\?\s*)"[^"]*(?<![\w:-])bg-(?:primary|foreground|ink|cta)(?![\w/-])[^"]*"/,
        );
  });
});
