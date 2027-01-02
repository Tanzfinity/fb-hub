import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Xero's terms don't allow its data to be used for AI. What the AI features read is checked here in the code, and behind
// each function in the database by supabase/tests/fin_link_quiet_test.sql, which has to know every one of them.
const FOLDERS = ["src/core/ai", "src/modules/assistant", "src/modules/regulatory/analysis"];
const files = FOLDERS.flatMap((f) =>
  readdirSync(f, { recursive: true, encoding: "utf8" })
    .filter((n) => /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) && !n.startsWith("eval"))
    .map((n) => join(f, n)),
);
files.push("src/app/admin/regulatory/actions.ts"); // the platform's own reading of law changes
const code = files.map((f) => [f, readFileSync(f, "utf8")] as const);
const named = (pattern: RegExp) => [
  ...new Set(code.flatMap(([, text]) => [...text.matchAll(pattern)].map((m) => m[1]))),
];

describe("AI features and a company's accounting software", () => {
  it("no AI feature reads Finance or an integration", () => {
    expect(files.length).toBeGreaterThan(25);
    const read = [...named(/\.rpc\(\s*"(\w+)"/g), ...named(/\.from\(\s*"(\w+)"/g)];
    expect(read.length).toBeGreaterThan(30);
    expect(read.filter((n) => /^(fin_|integration_)/.test(n))).toEqual([]);
    for (const [file, text] of code)
      expect([file, /modules\/finance|integrations\/accounts/.test(text)]).toEqual([file, false]);
  });
  it("every database function that they call is followed in the SQL suite", () => {
    const suite = readFileSync("supabase/tests/fin_link_quiet_test.sql", "utf8");
    const calls = named(/\.rpc\(\s*"(\w+)"/g);
    expect(calls.filter((n) => !suite.includes(`'${n}'`))).toEqual([]);
    // and the search of the workspace, which a person uses
    expect(suite).toContain("'search_workspace'");
  });
  it("no other file calls an AI service", () => {
    // one that does has to be read above
    const all = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((n) => /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n))
      .map((n) => join("src", n));
    const outside = all.filter(
      (f) =>
        !files.includes(f) &&
        !FOLDERS.some((d) => f.startsWith(d)) &&
        /api\.anthropic\.com|@anthropic-ai|core\/ai\/(orchestrator|gate|copilot|providers)/.test(
          readFileSync(f, "utf8"),
        ),
    );
    expect(outside).toEqual([]);
  });
});
