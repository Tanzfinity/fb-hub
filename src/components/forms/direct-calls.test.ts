import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Every server action a component calls itself must survive a lost connection (see `useKeep`). */
const files = (readdirSync("src", { recursive: true }) as string[])
  .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
  .map((f) => join("src", f));

function unguarded(source: string): string[] {
  if (!/^"use client"/m.test(source)) return [];
  const names = [
    ...source.matchAll(/import \{([^}]*)\} from "[^"]*actions(?:\/[^"]*)?";/g),
  ].flatMap((m) =>
    m[1]!
      .split(",")
      .map((n) => n.trim().split(" as ").at(-1)!)
      .filter((n) => /^[a-z]/.test(n)),
  );
  const inForm = /useKeptForm|<ActionForm/.test(source);
  return names.filter((name) =>
    [...source.matchAll(new RegExp(`(?<![\\w.])${name}\\(`, "g"))].some(({ index }) => {
      const before = source.slice(Math.max(0, index - 200), index);
      // Its own catch says what happened.
      if (/\bcatch\b/.test(source)) return false;
      if (/(keep(<[^(]*>)?\(\s*\(\) =>|orLost\()\s*$/.test(before)) return false;
      // The action of a form: the form itself keeps what was typed.
      const args = source.slice(index + name.length + 1, index + name.length + 13);
      return !(inForm && /^(prev|state|\{\}), fd/.test(args));
    }),
  );
}

/** Kept another way. */
const ELSEWHERE = [
  // review-dialog: keep(() => call(final)).
  "src/modules/rota/components/review-dialog.tsx publishRotaWeek",
  "src/modules/rota/components/review-dialog.tsx reviewRotaChanges",
  // report-thread: run() is orLost() for both.
  "src/modules/hr/cases/components/report-thread.tsx chooseReader",
  "src/modules/hr/cases/components/report-thread.tsx replyToReport",
  // The outbox keeps the entry until there is an answer.
  "src/modules/food-safety/components/offline-sync.tsx saveCleaningSignoff",
  "src/modules/food-safety/components/offline-sync.tsx saveTemperature",
  // Runs by itself when the page opens: nothing is typed, and the next visit does it.
  "src/modules/regulatory/components/mark-seen.tsx markRegulatorySeen",
  // The action of a form, called row by row: the form keeps the file.
  "src/modules/hr/partners/components/bring-in-form.tsx bringIn",
];

describe("server actions called straight from a component", () => {
  it("finds one that would lose the page", () => {
    const head = '"use client";\nimport { save } from "../actions";\n';
    expect(unguarded(`${head}await save({});`)).toEqual(["save"]);
    expect(unguarded(`${head}await keep(() => save({}));`)).toEqual([]);
  });

  it("are all kept when the connection is lost", () => {
    const found = files.flatMap((f) => unguarded(readFileSync(f, "utf8")).map((n) => `${f} ${n}`));
    expect(found.sort()).toEqual([...ELSEWHERE].sort());
  }, 30_000);
});
