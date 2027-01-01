import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Every server action a component calls itself must survive a lost connection (see `useKeep`). */
const files = (readdirSync("src", { recursive: true }) as string[])
  .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
  .map((f) => join("src", f));

/** Where the bracket that opens at `from` closes. */
function closing(source: string, from: number): number {
  const open = source[from]!;
  const close = open === "{" ? "}" : ")";
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    if (source[i] === open) depth++;
    else if (source[i] === close && --depth === 0) return i;
  }
  return -1;
}

/** This call has a catch of its own: it stands in the `try` of a `try … catch`, or `.catch(` follows it. */
function caught(source: string, index: number, name: string): boolean {
  let end = closing(source, index + name.length);
  for (;;) {
    const next = /^\s*\.(\w+)(?=\()/.exec(source.slice(end + 1));
    if (!next) break;
    if (next[1] === "catch") return true;
    end = closing(source, end + 1 + next[0].length);
  }
  return [...source.matchAll(/\btry (?=\{)/g)].some((m) => {
    const from = m.index + m[0].length;
    const to = closing(source, from);
    return from < index && index < to && /^\s*catch\b/.test(source.slice(to + 1));
  });
}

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
      if (caught(source, index, name)) return false;
      if (/(keep(<[^(]*>)?\(\s*\(\) =>|orLost\()\s*$/.test(before)) return false;
      // The action of a form: the form itself keeps what was typed.
      const args = source.slice(index + name.length + 1, index + name.length + 13);
      return !(inForm && /^(prev|state|\{\}), fd/.test(args));
    }),
  );
}

/** Kept another way. */
const ELSEWHERE = [
  // run() has the catch: the sheet stays open and says that it was not saved.
  "src/app/app/[orgSlug]/_dashboard/phone-customise.tsx resetPreference",
  "src/app/app/[orgSlug]/_dashboard/phone-customise.tsx savePreference",
  "src/components/app-shell/pins-editor.tsx resetPreference",
  "src/components/app-shell/pins-editor.tsx savePreference",
  "src/components/workspace/customise-board.tsx resetPreference",
  "src/components/workspace/customise-board.tsx savePreference",
  // `.catch` stands after the choice between the two; makeAccount is called by useKeptForm.
  "src/app/demo/open/open-demo.tsx makeAccount",
  "src/app/demo/open/open-demo.tsx openOwn",
  "src/app/demo/open/open-demo.tsx openSample",
  // decide() has the `.catch`: nothing was typed.
  "src/components/push/push-toggle.tsx savePushSubscription",
  // settleWithdraw() and recordShare() catch.
  "src/modules/events/components/menu-card.tsx withdrawMenu",
  "src/modules/events/components/share-sheet-buttons.tsx logSheetShared",
  // OrganiserView calls accept() with a `.catch`.
  "src/modules/events/documents/components/organiser-page.tsx acceptDocument",
  // sendBill(), CountSaver and the two callers of send() in the till count catch: the record stays on the device or in its box.
  "src/modules/finance/components/send-bill-form.tsx sendBillPhotos",
  "src/modules/finance/components/till-count-form.tsx handInCount",
  "src/modules/stock/components/count-sheet.tsx recordCount",
  // orFailed() catches.
  "src/modules/time/components/kiosk.tsx kioskClock",
  "src/modules/time/components/kiosk.tsx kioskIdentify",
  // send() is given to the outbox, and the two saves call it in a `try`.
  "src/modules/audits/components/audit-runner.tsx recordAnswer",
  "src/modules/daily-operations/components/checklist-runner.tsx recordResponse",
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

  it("goes by the call, not by a catch somewhere else in the file", () => {
    const head = '"use client";\nimport { save } from "../actions";\n';
    expect(unguarded(`${head}try { await save({}); } catch { tell(); }`)).toEqual([]);
    expect(unguarded(`${head}save({ a: f(1) }).catch(tell);`)).toEqual([]);
    expect(unguarded(`${head}try { other(); } catch { tell(); }\nawait save({});`)).toEqual([
      "save",
    ]);
    expect(unguarded(`${head}try { await save({}); } finally { done(); }`)).toEqual(["save"]);
  });

  it("are all kept when the connection is lost", () => {
    const found = files.flatMap((f) => unguarded(readFileSync(f, "utf8")).map((n) => `${f} ${n}`));
    expect(found.sort()).toEqual([...ELSEWHERE].sort());
  }, 30_000);
});
