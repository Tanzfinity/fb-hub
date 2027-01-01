import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { trailFor } from "./breadcrumb-trail";
import { OWNER_MENUS } from "./test-menus";

/**
 * One way back on every page (owner, 01/01/2027): on a computer the path above the title, on a
 * phone the page header's back link. Never both, never none. These read the sources.
 */
const PAGES = "src/app/app/[orgSlug]";
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
const sources = [PAGES, "src/modules", "src/components/app-shell"]
  .flatMap(files)
  .map((path) => ({ path, text: readFileSync(path, "utf8") }));

/** Steps inside a dialog, which is not a page. */
const STEPS = ["src/modules/rota/components/leave-dialog.tsx"];
/** Where the one back link and the path are made. */
const SHARED = ["page-header.tsx", "breadcrumbs.tsx", "phone-header.tsx"].map(
  (f) => `src/components/app-shell/${f}`,
);

/**
 * Tabs of a section: the row of tabs is the way back to the section's first page. "Rota today" is
 * a first page itself: the phone's Rota button opens it.
 */
const TABS = new Set([
  "allergens/chart",
  "allergens/dishes",
  "allergens/ingredients",
  "allergens/suppliers",
  "audits/templates",
  "finance/costs",
  "finance/daily-close",
  "finance/import",
  "finance/money-held",
  "finance/sales",
  "finance/setup/bills",
  "finance/setup/daily-close",
  "food-safety/equipment",
  "rota/today",
  "staff/documents/letters",
  "staff/documents/union",
  "staff/goals/paths",
  "staff/goals/successors",
  "staff/hiring/job-page",
  "staff/hiring/results",
  "staff/hiring/vacancies",
  "staff/hr-plan/changes",
  "staff/hr-plan/headcount",
  "staff/surveys/activities",
  "staff/surveys/questions",
]);

/** The opening tag of each page header in a source, to its own "/>". */
const headers = (text: string) =>
  [...text.matchAll(/<PageHeader\b/g)].map((m) => {
    let depth = 0;
    let i = m.index;
    for (; i < text.length; i++) {
      if (text[i] === "{") depth++;
      else if (text[i] === "}") depth--;
      else if (depth === 0 && text.startsWith("/>", i)) break;
    }
    return text.slice(m.index, i);
  });

/** A link whose words are a "back" message: `t("back")`, `t("haccp.backToPlan")`. */
const ownBackLink = (text: string) =>
  [...text.matchAll(/<(Link|a)\b[\s\S]*?<\/\1>/g)].some((m) =>
    /\{\w+\("(?:[\w.]+\.)?back(?:To[A-Z]\w*)?"/.test(m[0]),
  );

describe("one way back", () => {
  it("knows a page's own back link when it sees one", () => {
    expect(ownBackLink('<Link href={base}>\n  {t("haccp.backToPlan")}\n</Link>')).toBe(true);
    expect(ownBackLink('<Link href={base}>{t("open")}</Link>')).toBe(false);
  });

  it("no page brings its own back link: it gives `back` to PageHeader", () => {
    const own = sources
      .filter((s) => !SHARED.includes(s.path) && !STEPS.includes(s.path))
      .filter(
        (s) =>
          /\bArrowLeft\b|←|&larr;|\bdata-back\b|\bkeepBack\b/.test(s.text) || ownBackLink(s.text),
      )
      .map((s) => s.path);
    expect(own).toEqual([]);
  });

  it("a page with a path on a computer has a back link for a phone", () => {
    const none = sources
      .filter((s) => s.path.startsWith(PAGES) && s.path.endsWith("/page.tsx"))
      .filter((s) => {
        const route = s.path.slice(PAGES.length + 1, -"/page.tsx".length);
        const address = `/app/x/${route.replace(/\[[^\]]+\]/g, "id")}`;
        if (!trailFor(OWNER_MENUS, address).length || TABS.has(route)) return false;
        if (/\b(redirect|permanentRedirect)\(/.test(s.text) && !/<\w/.test(s.text)) return false;
        // Every state of the page: with its records, and the one that says there is no property.
        const tops = headers(s.text);
        // Some pages spread what all their states share; that part then holds `back`.
        const has = (top: string) =>
          /\bback=/.test(top) || (/\{\.\.\.\w+\}/.test(top) && /\bback: \{/.test(s.text));
        return tops.length ? !tops.every(has) : !/<BackLink\b|\bback=\{/.test(s.text);
      })
      .map((s) => s.path);
    expect(none).toEqual([]);
  });

  it("the path and the back link are never shown together", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(
      /@media \(width >= 48rem\) \{\s*&:has\(\[data-trail\]\) \[data-back\] \{\s*display: none;/,
    );
    const trail = sources.find((s) => s.path.endsWith("/breadcrumbs.tsx"))!.text;
    expect(trail).toMatch(/data-trail className="[^"]*max-md:hidden/);
  });
});
