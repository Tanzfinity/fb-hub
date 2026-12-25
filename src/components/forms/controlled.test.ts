import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { restoreControlled } from "./keep-values";

/** Every component file, read as text. */
const files = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
  .map((f) => ({ name: f.replaceAll("\\", "/"), text: readFileSync(join("src", f), "utf8") }));

/** The sign-in family keeps its values with the answer from the server, not with a hook. */
const AUTH = /^app\/\(auth\)\/(forgot-password|sign-up|sign-in|reset-password)\//;

describe("forms keep what people typed", () => {
  it("no form uses useActionState by itself: useKeptForm or ActionForm guards the reset", () => {
    const bare = files
      .filter((f) => /\buseActionState\b/.test(f.text) && !AUTH.test(f.name))
      .map((f) => f.name);
    expect(bare).toEqual([]);
  });

  it("every form with useKeptForm gives the hook its form", () => {
    const missing = files
      .filter((f) => /\buseKeptForm\b/.test(f.text) && /<form\b/.test(f.text))
      .filter(
        (f) =>
          (f.text.match(/<form\b/g) ?? []).length !==
          (f.text.match(/<form\b(?:(?!<\/form)[\s\S])*?\bref=\{/g) ?? []).length,
      )
      .map((f) => f.name);
    // The checklist's readings are saved one by one, without a server action on the form.
    expect(missing).toEqual(["modules/daily-operations/components/checklist-runner.tsx"]);
  });

  it("a tick box or list driven by state says so, so a reset cannot change what is shown", () => {
    const unmarked: string[] = [];
    for (const f of files)
      for (const m of f.text.matchAll(/<(input|select)\b(?:[^<>]|=>)*>/g)) {
        const driven = m[1] === "input" ? /\schecked=\{/ : /\svalue=\{/;
        if (driven.test(m[0]) && !/data-controlled=\{/.test(m[0]))
          unmarked.push(`${f.name}:${f.text.slice(0, m.index).split("\n").length}`);
      }
    expect(unmarked).toEqual([]);
  });
});

describe("restoreControlled", () => {
  const control = (type: string, state: string, value = "on") => ({
    type,
    value,
    checked: false,
    dataset: { controlled: state },
  });

  it("puts back what state says after the browser's reset", () => {
    const select = control("select-one", "kitchen", "first");
    const tick = control("checkbox", "true");
    restoreControlled([select, tick]);
    expect(select.value).toBe("kitchen");
    expect(tick.checked).toBe(true);
  });

  it("follows a list that its own form has just emptied, not what it showed before", () => {
    const select = control("select-one", "", "old supplier");
    const tick = { ...control("checkbox", "false"), checked: true };
    restoreControlled([select, tick]);
    expect(select.value).toBe("");
    expect(tick.checked).toBe(false);
  });
});
