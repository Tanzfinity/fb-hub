import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import messages from "../src/messages/en-GB.json";

/**
 * Nothing may be missing from a printed table (UI check, 01/01/2027): the allergen chart lost half
 * its allergens on A4. The page is printed to a real PDF, upright and sideways, and the words are
 * read back from the paper: words that are cut off are not in the file.
 * Only reads. Needs the showcase demo (or another business with approved dishes and a
 * published HACCP plan), its owner, and `pdftotext` (poppler-utils). On the local app (scripts/local-app):
 *   E2E_BASE_URL=http://localhost:3100 E2E_PRINT_BUSINESS=oakmere-demo E2E_OWNER_EMAIL=… …
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};
const business = process.env.E2E_PRINT_BUSINESS ?? "";
const app = `/app/${business}`;

test.skip(
  !owner.email || !business,
  "Set E2E_OWNER_* and E2E_PRINT_BUSINESS to run the print tests.",
);

async function open(page: Page, path: string) {
  await page.goto(path);
  if (!new URL(page.url()).pathname.startsWith("/sign-in")) return;
  await page.getByLabel("Email address").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
  await page.goto(path);
}

/** The words that are really on the paper. */
async function paper(page: Page, landscape: boolean): Promise<string> {
  const pdf = await page.pdf({
    format: "A4",
    landscape,
    margin: { top: "10mm", bottom: "10mm", left: "10mm", right: "10mm" },
  });
  return execFileSync("pdftotext", ["-layout", "-", "-"], { input: pdf }).toString();
}

const words = (name: string) => name.split(" ");
const times = (text: string, word: RegExp) => (text.match(word) ?? []).length;

for (const landscape of [false, true]) {
  const way = landscape ? "landscape" : "portrait";

  test(`the allergen chart has every allergen and every "Contains" on ${way} paper`, async ({
    page,
  }) => {
    await open(page, `${app}/allergens/chart`);
    // The download has every approved dish, whatever the screen or the paper leaves out.
    const csv = await (await page.request.get(`${app}/allergens/chart/export`)).text();
    const contains = times(csv, /\bContains\b/g);
    const may = times(csv, /\bMay contain\b/g);
    expect(contains).toBeGreaterThan(0);

    const text = await paper(page, landscape);
    const names = Object.values(messages.allergens.columnNames);
    expect(names).toHaveLength(14);
    for (const word of names.flatMap(words))
      expect(text, `"${word}" is on the paper`).toMatch(new RegExp(`\\b${word}\\b`));
    // The note explains both words once.
    expect(times(text, /\bContains\b/g) - 1).toBe(contains);
    expect(times(text, /\bMay\s/g) - 1).toBe(may);
    for (const word of messages.allergens.chart.legend.match(/[\w-]+/g)!)
      expect(text, `"${word}" of the note is on the paper`).toContain(word);
    const dishes = page.getByRole("table").getByRole("rowheader").locator("span:first-child");
    for (const dish of await dishes.allTextContents())
      for (const word of dish.split(" ")) expect(text).toContain(word);

    expect(text, "the demo notice stays off the paper").not.toContain(messages.app.demo.exit);

    // Every sheet with dishes on it says which part it is and names its seven allergens.
    const sheets = text.split("\f").filter((sheet) => /\bversion\s/.test(sheet));
    expect(sheets.length).toBeGreaterThan(0);
    for (const sheet of sheets) {
      const parts = [0, 1].filter((n) => sheet.includes(`Part ${n + 1} of 2`));
      expect(parts.length, "the sheet says which part it is").toBeGreaterThan(0);
      for (const word of parts.flatMap((n) => names.slice(n * 7, n * 7 + 7)).flatMap(words))
        expect(sheet, `"${word}" heads a column of this sheet`).toMatch(
          new RegExp(`\\b${word}\\b`),
        );
    }
  });
}

/** Pages with a Print button and a table wider than a phone. */
const pages = [
  { path: "/reports/haccp-suppliers", name: "HACCP and suppliers report" },
  { path: "/reports/allergens", name: "allergen report" },
  { path: "/reports/payroll?period=lastMonth", name: "payroll report" },
  {
    path: "/food-safety/haccp",
    name: "HACCP plan",
    follow: /\/food-safety\/haccp\/[0-9a-f-]{36}$/,
  },
];

for (const target of pages)
  test(`every table of the ${target.name} is whole on paper`, async ({ page }) => {
    await open(page, `${app}${target.path}`);
    if (target.follow) {
      const hrefs = await page
        .locator("main a")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
      const href = hrefs.find((h) => target.follow!.test(h));
      expect(href, "a plan to open").toBeTruthy();
      await page.goto(`${href}/v/1`);
    }
    const words = await page.locator("main table").evaluateAll((tables) =>
      tables.flatMap((table) => {
        const found: string[] = [];
        const walk = document.createTreeWalker(table, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) found.push(...walk.currentNode.textContent!.split(/\s+/));
        return found.filter((w) => w.length > 2);
      }),
    );
    expect(words.length).toBeGreaterThan(5);
    for (const landscape of [false, true]) {
      const text = await paper(page, landscape);
      expect(
        [...new Set(words)].filter((w) => !text.includes(w)),
        landscape ? "landscape" : "portrait",
      ).toEqual([]);
    }
  });
