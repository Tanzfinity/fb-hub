#!/usr/bin/env node
// Captures the screenshots used by the public Help Centre (/help) from the showcase
// demo business, and records where each highlighted control sits so the guide can
// draw numbered markers over it.
//
// Usage (the app must be running, for example with `pnpm start`):
//   HELP_DEMO_PASSWORD=... node scripts/help-screenshots.mjs [shot-id ...]
// With the local app (scripts/local-app) every shot can be taken in one go, each as the
// person it names in `as`:
//   HELP_BASE_URL=http://localhost:<port> HELP_USERS_FILE=<run dir>/users.json \
//     node scripts/help-screenshots.mjs [shot-id ...]
// Without HELP_USERS_FILE, a shot with `as` needs HELP_DEMO_EMAIL set to such a person
// (the dish pictures need a head chef). Shots marked `localOnly` save something, so they
// refuse to run anywhere but on this machine.
//
// HELP_OUT_DIR=<folder> writes the pictures and shots.json there instead, for a trial run.
//
// Passwords are never stored in the repository or printed. Only fictional demo data
// appears in the images. Apart from `localOnly` shots nothing is saved to the demo: forms
// are filled and then closed or discarded.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { moreShots } from "./help-shots-more.mjs";
import { totp } from "./local-app/auth.mjs";

const require = createRequire(import.meta.url);
const sharp = require(require.resolve("sharp", { paths: [require.resolve("next")] }));

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const trial = process.env.HELP_OUT_DIR;
const outDir = trial ?? path.join(root, "public", "help");
const manifestPath = path.join(trial ?? path.join(root, "src", "help"), "shots.json");

const base = process.env.HELP_BASE_URL ?? "http://localhost:3000";
const email = process.env.HELP_DEMO_EMAIL ?? "demo@fbhub.test";
const password = process.env.HELP_DEMO_PASSWORD;
const org = process.env.HELP_ORG ?? "oakmere-demo";
const users = process.env.HELP_USERS_FILE
  ? JSON.parse(await readFile(process.env.HELP_USERS_FILE, "utf8"))
  : null;
const local = /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(base);
/** The address shown in the pictures instead of this machine's own. */
const SHOWN_ADDRESS = "https://fb-hub-eight.vercel.app";
if (!password && !users) {
  console.error("Set HELP_USERS_FILE, or HELP_DEMO_PASSWORD to the demo account's password.");
  process.exit(1);
}

const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
};

const app = (p = "") => `${base}/app/${org}${p}`;

async function go(page, url) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await settle(page);
}

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(400);
}

/** Puts an element in the middle of the screen, so fixed bars do not cover it. */
async function centre(locator) {
  await locator.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" }));
  await locator.page().waitForTimeout(250);
}

/** Shows the public address wherever the page's text or boxes name this machine. */
async function hideLocalAddress(page) {
  if (!local) return;
  await page.evaluate(
    ([from, to]) => {
      const host = from.replace(/^https?:\/\//, "");
      const swap = (text) =>
        text.replaceAll(from, to).replaceAll(host, to.replace(/^https?:\/\//, ""));
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode())
        if (walker.currentNode.data.includes(host))
          walker.currentNode.data = swap(walker.currentNode.data);
      for (const box of document.querySelectorAll("input, textarea"))
        if (box.value.includes(host)) box.value = swap(box.value);
    },
    [new URL(base).origin, SHOWN_ADDRESS],
  );
}

/** Covers something private (a PIN, a code) with other words, in the picture only. */
async function cover(page, pattern, words) {
  await page.evaluate(
    ([source, to]) => {
      const re = new RegExp(source, "g");
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode())
        if (walker.currentNode.data.search(re) >= 0)
          walker.currentNode.data = walker.currentNode.data.replace(re, to);
    },
    [pattern.source, words],
  );
}

async function chooseProperty(page, name) {
  const select = page.locator("select:visible").filter({ hasText: name }).first();
  const current = await select.evaluate((s) => s.options[s.selectedIndex]?.text ?? "");
  if (current !== name) {
    await select.selectOption({ label: name });
    await page.waitForTimeout(2000);
    await go(page, page.url());
  }
}

/** A visible <label> by its text (radio and checkbox cards, whose input is hidden). */
function label(page, text) {
  return page.locator("label:visible").filter({ hasText: text }).first();
}

/**
 * Each shot: the device, how to get the screen ready, and the controls to mark in
 * the order the guide refers to them (marker 1, 2, 3 …).
 */
const SHOTS = [
  // Guide: find your way around
  {
    id: "nav-overview",
    device: "desktop",
    async prepare(page) {
      await go(page, app());
      await settle(page);
    },
    markers: (page) => [
      // 1 logo, 2 search, 3 property, 4 menu, 5 My work
      page
        .locator("header")
        .getByRole("link", { name: /Taventra Hub/ })
        .first(),
      page
        .locator("header")
        .getByRole("button", { name: /^Search/ })
        .first(),
      page.locator("header select:visible").first(),
      page.getByRole("navigation", { name: "Main" }).first(),
      page.locator("header").getByRole("link", { name: /^My work/ }),
    ],
  },
  {
    id: "nav-action-centre",
    device: "desktop",
    async prepare(page) {
      await go(page, app());
      await settle(page);
    },
    markers: (page) => [
      // 1 Needs you, 2 Today
      page.getByRole("heading", { name: "Needs you" }),
      page.getByRole("heading", { name: "Today", exact: true }),
    ],
  },
  {
    id: "nav-account",
    device: "desktop",
    async prepare(page) {
      await go(page, app());
      await settle(page);
      // Open the account menu so its choices are on screen.
      await page.getByRole("button", { name: "Your account" }).click();
      await page.waitForTimeout(250);
    },
    markers: (page) => [
      // 1 the theme choice, 2 Two-step sign-in, 3 Sign out (the open menu itself is the context)
      page
        .getByRole("radiogroup")
        .or(page.getByRole("group").filter({ hasText: "Light" }))
        .first(),
      page.getByRole("link", { name: "Two-step sign-in" }),
      page.getByRole("button", { name: "Sign out" }).last(),
    ],
  },

  // Guide: complete a checklist (phone)
  {
    id: "checklist-list",
    device: "phone",
    async prepare(page) {
      await go(page, app("/checklists"));
      await settle(page);
      await chooseProperty(page, "Oakmere House");
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(250);
    },
    markers: (page) => [
      page.getByRole("navigation").last().getByRole("link", { name: /^Menu/ }),
      page.locator("select:visible").first(),
      page.getByRole("button", { name: "Continue" }).first(),
    ],
  },
  {
    id: "checklist-tick",
    device: "phone",
    async prepare(page) {
      await go(page, app("/checklists"));
      await settle(page);
      await chooseProperty(page, "Oakmere House");
      // Open a checklist that is already in progress; never start a new one.
      await page.getByRole("button", { name: "Continue" }).first().click();
      await page.waitForURL(/\/checklists\/runs\//, { waitUntil: "domcontentloaded" });
      await settle(page);
    },
    markers: (page) => [
      page
        .locator("main")
        .getByText(/^\d+ of \d+ done$/)
        .locator(".."),
      page.getByRole("button", { name: /^Done$/ }).first(),
    ],
  },
  {
    id: "checklist-temperature",
    device: "phone",
    reuse: "checklist-tick",
    async prepare(page) {
      await centre(page.getByText("Walk-in freezer").first());
    },
    markers: (page) => [
      page.locator("input[inputmode=decimal], input[type=number]").nth(1),
      page.getByRole("button", { name: "Record" }).nth(1),
      page.getByText("Outside the safe range").first().locator(".."),
    ],
  },
  {
    id: "checklist-complete",
    device: "phone",
    reuse: "checklist-tick",
    async prepare(page) {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(300);
    },
    markers: (page) => [
      page.getByRole("button", { name: /Mark as done/ }).last(),
      page.getByRole("button", { name: /Complete checklist/ }),
    ],
  },

  // Guide: build and publish the rota
  {
    id: "rota-open",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/rota"));
      await settle(page);
      await chooseProperty(page, "Oakmere Brasserie");
    },
    markers: (page) => [
      page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "HR & Payroll" }),
      page.locator("select:visible").first(),
      page.getByRole("link", { name: "Next week" }).first(),
      page.getByRole("link", { name: "Week", exact: true }).first(),
    ],
  },
  {
    id: "rota-add-shift",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/rota"));
      await settle(page);
      await chooseProperty(page, "Oakmere Brasserie");
      const cell = page.getByRole("button", { name: /^Add a shift for Alice Collins on Sat/ });
      await centre(cell);
      await cell.click();
      const dialog = page.getByRole("dialog");
      await dialog.locator("input[type=time]").nth(0).fill("17:00");
      await dialog.locator("input[type=time]").nth(1).fill("22:00");
      await dialog.locator("input[type=time]").nth(1).blur();
      await page.waitForTimeout(200);
    },
    focus: (page) => page.getByRole("dialog"),
    markers: (page) => [
      page.getByRole("dialog").locator("input[type=time]").nth(0),
      page.getByRole("dialog").locator("select").last(),
      page.getByRole("dialog").getByRole("button", { name: "Add shift", exact: true }),
    ],
  },
  {
    id: "rota-unsaved",
    device: "desktop",
    reuse: "rota-add-shift",
    async prepare(page) {
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Add shift", exact: true })
        .click();
      await page.waitForTimeout(500);
    },
    markers: (page) => [
      page.getByRole("button", { name: /Unsaved/ }).first(),
      page.getByRole("button", { name: "Undo" }),
      page.getByRole("button", { name: "Discard" }),
      page.getByRole("button", { name: "Review and save" }),
    ],
  },
  {
    id: "rota-review",
    device: "desktop",
    reuse: "rota-add-shift",
    async prepare(page) {
      await page.getByRole("button", { name: "Review and save" }).click();
      await page
        .getByText("Checking the rota…")
        .waitFor({ state: "detached", timeout: 30000 })
        .catch(() => {});
      const save = page.getByRole("dialog").getByRole("button", { name: "Save changes" });
      for (let i = 0; i < 40 && !(await save.isEnabled().catch(() => false)); i++)
        await page.waitForTimeout(250);
      await page.waitForTimeout(500);
      if (process.env.HELP_DEBUG) console.log(await page.getByRole("dialog").innerText());
    },
    focus: (page) => page.getByRole("dialog"),
    markers: (page) => [
      page.getByRole("dialog").getByRole("button").filter({ hasText: /^Save/ }).last(),
    ],
    // Leave without saving anything.
    async cleanup(page) {
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      const discard = page.getByRole("button", { name: "Discard" });
      if (await discard.isVisible()) {
        await discard.click();
        const confirm = page.getByRole("dialog").getByRole("button", { name: /Discard/ });
        if (await confirm.isVisible().catch(() => false)) await confirm.click();
      }
    },
  },
  {
    id: "rota-publish",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/rota"));
      await settle(page);
      await chooseProperty(page, "Oakmere Brasserie");
      // The first week from today that still has draft shifts.
      const publish = page.getByRole("button", { name: "Publish rota" });
      for (let i = 0; i < 5 && !(await publish.isVisible().catch(() => false)); i++) {
        await page.getByRole("link", { name: "Next week" }).first().click();
        await settle(page);
      }
    },
    markers: (page) => [page.getByRole("button", { name: "Publish rota" })],
  },
  {
    id: "rota-publish-confirm",
    device: "desktop",
    reuse: "rota-publish",
    async prepare(page) {
      await page.getByRole("button", { name: "Publish rota" }).click();
      await page
        .getByText("Checking the rota…")
        .waitFor({ state: "detached", timeout: 30000 })
        .catch(() => {});
      await page.waitForTimeout(500);
      if (process.env.HELP_DEBUG) console.log(await page.getByRole("dialog").innerText());
    },
    focus: (page) => page.getByRole("dialog"),
    markers: (page) => [
      page.getByRole("dialog").getByRole("checkbox").first(),
      page.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }),
    ],
    // Close the window without publishing.
    async cleanup(page) {
      await page.keyboard.press("Escape");
    },
  },
  // Guide: turn on two-step sign-in
  {
    id: "mfa-security",
    device: "desktop",
    async prepare(page) {
      await go(page, `${base}/account/security`);
    },
    markers: (page) => [page.getByRole("button", { name: "Set up an authenticator app" })],
  },

  // Guide: set up properties, departments and modules
  {
    id: "settings-properties",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/settings/locations"));
      await page.getByRole("link", { name: "Add a property" }).click();
      await page.getByLabel("Property name").first().waitFor();
      await settle(page);
    },
    markers: (page) => [
      page.locator("main").getByRole("link", { name: "Properties", exact: true }),
      page.getByLabel("Property name").first(),
      page.getByRole("button", { name: "Add property" }),
    ],
  },
  {
    id: "settings-departments",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/settings/locations"));
      await page
        .locator("main summary")
        .filter({ hasText: /^Oakmere Brasserie/ })
        .click();
      await settle(page);
    },
    markers: (page) => [
      page.getByRole("heading", { name: "Departments" }).first(),
      page.getByRole("button", { name: "Add department" }).first(),
      page.getByRole("heading", { name: "Outlets" }).first(),
    ],
  },
  {
    id: "settings-modules",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/settings/modules"));
    },
    markers: (page) => [
      page.getByRole("heading", { name: "Switch on only what you need" }),
      page.getByRole("button", { name: "Switch off" }).first(),
    ],
  },

  // Guide: invite your team
  {
    id: "settings-invite",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/settings/people?new=person"));
      await page.getByLabel("Their email address").fill("new.starter@example.com");
    },
    markers: (page) => [
      page.getByLabel("Their email address"),
      page.getByLabel("Role", { exact: true }),
      page.getByLabel("Property", { exact: true }),
      page.getByRole("button", { name: "Create invitation link" }),
    ],
  },
  {
    id: "settings-roles",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/settings/roles?new=role"));
    },
    markers: (page) => [
      page.getByLabel("Role name"),
      page.getByLabel("Start from"),
      page.locator("main").getByRole("heading", { name: "Roles", exact: true, level: 2 }),
    ],
  },

  // Guide: use Today and the Action Centre
  {
    id: "actions-panel",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/actions"));
      await page.getByRole("button", { name: /^More/ }).first().click();
      await page.waitForTimeout(300);
    },
    focus: (page) => page.locator("details[open]").first(),
    markers: (page) => [
      page.getByRole("combobox", { name: "Type" }),
      page.getByRole("button", { name: "I'll deal with it" }).first(),
      page.getByLabel("Give to").first(),
      page.getByRole("button", { name: "Snooze", exact: true }).first(),
    ],
  },

  // Guide: tasks and shift handovers
  {
    id: "tasks-new",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/tasks?new=task"));
      await page.getByLabel("Task", { exact: true }).fill("Restock the bar fridge before service");
    },
    markers: (page) => [
      page.getByLabel("Task", { exact: true }),
      page.getByLabel("Assign to"),
      page.getByLabel("Repeats"),
      page.getByRole("button", { name: "Create task" }),
    ],
  },
  {
    id: "handover-new",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/handovers/new"));
    },
    markers: (page) => [
      page.getByRole("button", { name: "Evening", exact: true }).locator(".."),
      page.getByLabel("Summary"),
      page.getByRole("button", { name: "Incident", exact: true }).locator(".."),
    ],
  },
  {
    id: "handover-submit",
    device: "desktop",
    reuse: "handover-new",
    async prepare(page) {
      await centre(page.getByRole("button", { name: "Submit shift handover" }));
    },
    markers: (page) => [page.getByRole("button", { name: "Submit shift handover" })],
  },

  // Guide: report an issue (phone)
  {
    id: "issue-type",
    device: "phone",
    as: "staff",
    async prepare(page) {
      await go(page, app("/issues/new"));
      await label(page, /^Food safety$/).click();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(250);
    },
    markers: (page) => [label(page, /^Food safety$/)],
  },
  {
    id: "issue-details",
    device: "phone",
    as: "staff",
    reuse: "issue-type",
    async prepare(page) {
      await page.getByLabel("What's wrong?").fill("Fridge door seal is split");
      await label(page, /^High$/).click();
      await centre(page.getByLabel("What's wrong?"));
    },
    markers: (page) => [page.getByLabel("What's wrong?")],
  },
  {
    id: "issue-send",
    device: "phone",
    as: "staff",
    reuse: "issue-details",
    async prepare(page) {
      await centre(label(page, /Take or add a photo/));
    },
    markers: (page) => [
      label(page, /^High$/),
      label(page, /Take or add a photo/),
      page.getByRole("button", { name: "Send report" }),
    ],
  },

  // Guide: record and approve leave
  {
    id: "leave-record",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/rota/leave"));
    },
    markers: (page) => [
      page.getByLabel("Person").first(),
      page.getByLabel("Type", { exact: true }).first(),
      page.getByLabel("From").first(),
      page.getByRole("button", { name: "Record", exact: true }),
    ],
  },
  // Guide: set up clocking and approve timesheets
  {
    id: "clocking-setup",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/rota/clocking"));
    },
    markers: (page) => [
      label(page, /^QR code on their phone/),
      label(page, /^Tablet at the property/),
      page.getByLabel("Allowed distance (metres)"),
      label(page, /^Approve matching timesheets automatically/),
    ],
  },
  {
    id: "timesheets-approve",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/rota/timesheets"));
    },
    markers: (page) => [
      page.getByRole("link", { name: "Next week" }),
      page.getByRole("button", { name: /^Approve \d+ entr/ }),
      page.getByRole("button", { name: /^Correct ?, / }).first(),
      page.getByRole("link", { name: "Download (CSV)" }),
    ],
  },

  // Guide: staff profiles and onboarding
  {
    id: "staff-list",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/staff"));
    },
    markers: (page) => [
      page.locator("main").getByRole("link", { name: "Skills matrix" }).locator(".."),
      page.locator("main a").filter({ hasText: /^Alice Collins/ }),
    ],
  },
  {
    id: "staff-profile",
    device: "desktop",
    reuse: "staff-list",
    async prepare(page) {
      await page
        .locator("main a")
        .filter({ hasText: /^Alice Collins/ })
        .click();
      await page.waitForURL(/\/staff\/[0-9a-f-]{36}/);
      await settle(page);
    },
    markers: (page) => [
      page.locator("main").getByRole("link", { name: "Onboarding", exact: true }),
      page.locator("main").getByRole("link", { name: "Qualifications and skills" }),
    ],
  },
  {
    id: "onboarding-steps",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/staff/onboarding"));
    },
    markers: (page) => [
      page.getByLabel("New step"),
      page.getByRole("button", { name: "Add step", exact: true }),
      page.getByRole("button", { name: "Add suggested steps" }),
    ],
  },

  // Guide: food safety records
  {
    id: "fs-temperatures",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/food-safety"));
      await page.getByLabel("Reading for Prep fridge (°C)").fill("3.5");
    },
    markers: (page) => [
      page.locator("main").getByRole("link", { name: "Cleaning", exact: true }).locator(".."),
      page.getByLabel("Reading for Prep fridge (°C)"),
      page
        .getByLabel("Reading for Prep fridge (°C)")
        .locator("xpath=ancestor::form[1]")
        .getByRole("button", { name: "Record" }),
    ],
  },
  {
    id: "fs-cleaning",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/food-safety/cleaning"));
    },
    markers: (page) => [
      page.getByRole("button", { name: /^Sign off / }).first(),
      label(page, /^Add photo/),
      page.getByRole("heading", { name: "Missed" }),
    ],
  },
  {
    id: "fs-deliveries",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/food-safety/deliveries?new=1"));
      await centre(page.getByLabel(/Chilled food temperature/));
    },
    markers: (page) => [
      page.getByLabel("Supplier"),
      page.getByLabel(/Chilled food temperature/),
      label(page, /^Accepted with an issue$/),
    ],
  },
  {
    id: "fs-records",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/food-safety/records"));
    },
    markers: (page) => [
      page.getByLabel("From", { exact: true }),
      page.getByRole("button", { name: "Show", exact: true }),
      page.getByRole("button", { name: "Print" }),
      page.getByRole("heading", { name: "Summary" }),
    ],
  },

  // Guide: approve a dish's allergen information
  {
    id: "allergen-dishes",
    device: "desktop",
    as: "head-chef",
    async prepare(page) {
      await go(page, app("/allergens/dishes"));
    },
    markers: (page) => [
      page.locator("main a").filter({ hasText: /^Beef and soy skewers/ }),
      page.locator("main a").filter({ hasText: /^Bowl of chips/ }),
    ],
  },
  {
    id: "allergen-dish-recipe",
    device: "desktop",
    reuse: "allergen-dishes",
    async prepare(page) {
      await page
        .locator("main a")
        .filter({ hasText: /^Beef and soy skewers/ })
        .click();
      await page.waitForURL(/\/allergens\/dishes\/[0-9a-f-]{36}/);
      await settle(page);
      await centre(page.getByLabel("Ingredient or sub-recipe"));
    },
    markers: (page) => [
      page.getByRole("heading", { name: "Ingredients and sub-recipes" }),
      page.getByLabel("Ingredient or sub-recipe"),
    ],
  },
  {
    id: "allergen-dish-approve",
    device: "desktop",
    reuse: "allergen-dish-recipe",
    async prepare(page) {
      await centre(page.getByRole("heading", { name: "Approve allergen information" }));
    },
    markers: (page) => [
      label(page, /^I have checked the suggested allergens/),
      page.getByRole("button", { name: "Approve and publish" }),
    ],
  },
  {
    id: "allergen-chart",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/allergens/chart"));
    },
    markers: (page) => [
      page.getByRole("button", { name: "Print" }),
      page.getByRole("link", { name: "Download CSV" }),
    ],
  },

  // Guide: read your reports
  {
    id: "reports-overview",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/reports/operations"));
    },
    markers: (page) => [
      page
        .getByRole("link", { name: "This week" })
        .locator("xpath=ancestor::*[self::ul or self::nav or self::div][1]"),
      page.locator("main").getByRole("combobox", { name: "Property" }),
      page.locator("main summary").filter({ hasText: "Download" }).first(),
      page.getByRole("heading", { name: "Key findings" }),
    ],
  },

  // Guide: your shifts and leave (phone)
  {
    id: "my-shifts",
    device: "phone",
    as: "staff",
    async prepare(page) {
      await go(page, app("/rota/me"));
      await page
        .getByRole("heading", { name: "Upcoming shifts" })
        .evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 120));
      await page.waitForTimeout(250);
    },
    markers: (page) => [page.getByRole("heading", { name: "Upcoming shifts" })],
  },
  {
    id: "my-leave",
    device: "phone",
    as: "staff",
    async prepare(page) {
      await go(page, app("/requests?new=leave"));
      await centre(page.getByLabel("Last day"));
    },
    markers: (page) => [
      page.getByLabel("Type of leave"),
      page.getByLabel("First day"),
      page.getByRole("button", { name: "Send request" }),
    ],
  },

  // Guide: report and fix a fault
  {
    id: "maint-new",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/maintenance/new"));
      await page.getByLabel("What's wrong?").fill("Dishwasher not draining");
    },
    markers: (page) => [
      page.getByLabel("What's wrong?"),
      page.getByLabel("Equipment"),
      label(page, /^High$/),
    ],
  },
  {
    id: "maint-job",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/maintenance"));
      await page
        .locator("main a")
        .filter({ hasText: /^Ice machine leaking/ })
        .first()
        .click();
      await page.waitForURL(/\/maintenance\/[0-9a-f-]{36}/);
      await settle(page);
      const assign = page.locator("summary").filter({ hasText: /^Assign and prioritise/ });
      await assign.click();
      await centre(assign);
    },
    markers: (page) => [
      page.locator("summary").filter({ hasText: /^Assign and prioritise/ }),
      page.getByLabel("Person assigned"),
      page.getByLabel("Status", { exact: true }),
    ],
  },

  // Guide: run an audit
  {
    id: "audit-start",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/audits?new=1"));
      await centre(page.getByRole("heading", { name: "Due soon" }));
    },
    markers: (page) => [
      page.getByLabel("Template"),
      page
        .getByLabel("Template")
        .locator("xpath=ancestor::form[1]")
        .getByRole("button", { name: "Start audit" }),
      page.getByRole("link", { name: "Awaiting approval" }),
    ],
  },
  {
    id: "audit-result",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/audits"));
      await page
        .locator("main a")
        .filter({ hasText: /Below pass mark/ })
        .first()
        .click();
      await page.waitForURL(/\/audits\/runs\//);
      await settle(page);
      if (process.env.HELP_DEBUG) console.log(await page.locator("main").innerText());
    },
    markers: (page) => [page.getByText(/against a pass mark of/).first()],
  },

  // Guide: count stock
  {
    id: "stock-items",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/stock"));
    },
    markers: (page) => [
      page.locator("main").getByRole("link", { name: "Stocktakes" }),
      page.locator("main").getByRole("link", { name: "Waste" }),
      page.locator("main").getByRole("link", { name: "Stock deliveries" }),
      page.getByRole("link", { name: "To reorder" }),
    ],
  },
  {
    id: "stocktake-start",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/stock/stocktakes?new=stocktake"));
    },
    markers: (page) => [
      page.getByLabel("What to count"),
      page.getByRole("button", { name: "Start counting" }),
    ],
  },

  // Guide: plan an event
  {
    id: "events-list",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/events"));
    },
    markers: (page) => [
      page.getByRole("link", { name: "New booking" }),
      page.getByRole("link", { name: "Upcoming" }).locator(".."),
      page.locator("main a").filter({ hasText: /Patel family celebration/ }),
    ],
  },
  {
    id: "event-detail",
    device: "desktop",
    reuse: "events-list",
    async prepare(page) {
      await page
        .locator("main a")
        .filter({ hasText: /Patel family celebration/ })
        .click();
      await page.waitForURL(/\/events\/[0-9a-f-]{36}/);
      await settle(page);
      await centre(page.getByLabel("Final numbers"));
    },
    markers: (page) => [
      page.getByRole("heading", { name: "Booking status" }),
      page.getByLabel("Final numbers"),
      page.getByRole("button", { name: "Save final numbers" }),
    ],
  },
  {
    id: "event-sheet",
    device: "desktop",
    reuse: "event-detail",
    async prepare(page) {
      await page
        .locator("main nav")
        .getByRole("link", { name: "Function sheet", exact: true })
        .last()
        .click();
      await settle(page);
    },
    markers: (page) => [
      page.getByRole("link", { name: "Edit the working sheet" }),
      page.getByRole("button", { name: "Issue a new version" }),
      page.locator("main nav").getByRole("link", { name: "Tasks" }),
    ],
  },

  // Guide: ask the assistant
  {
    id: "assistant-ask",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/assistant"));
    },
    markers: (page) => [
      page.getByText("Practice mode", { exact: true }).first().locator(".."),
      page.getByLabel("Your question"),
      page.getByRole("button", { name: "Send", exact: true }),
      page.getByRole("button", { name: "How do I wash my hands properly?" }),
    ],
  },
];

async function signIn(browser, { device, as, signedOut, twoStep, property }) {
  const context = await browser.newContext({
    ...DEVICES[device],
    locale: "en-GB",
    timezoneId: "Europe/London",
    colorScheme: "light",
  });
  // The guides show the product as a customer sees it, without the demo banner, and without
  // the company details under the sign-in pages, which change.
  await context.addInitScript(() => {
    addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent =
        "[data-demo-banner],nextjs-portal{display:none!important} footer.text-xs{visibility:hidden}";
      document.head.append(style);
    });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  if (signedOut) return page;
  const user = users?.find((u) => u.key === (as ?? "owner"));
  if (users && !user) throw new Error(`no person "${as}" in HELP_USERS_FILE`);
  await page.goto(`${base}/sign-in`);
  await page.getByLabel("Email address").fill(user?.email ?? email);
  await page.getByLabel("Password").fill(user?.password ?? password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/app\//);
  if (twoStep) await turnOnTwoStep(page, user?.password ?? password);
  if (property) {
    await go(page, app("/tasks"));
    await chooseProperty(page, property);
  }
  return page;
}

/** Signs in with an authenticator app made up for this run; `turnOffTwoStep` removes it. */
async function turnOnTwoStep(page, ownPassword) {
  if (!local) throw new Error("two-step shots only run on the local app");
  await go(page, `${base}/account/security`);
  // A demo is never asked for two-step sign-in, so there is nothing to set up.
  if ((await page.getByLabel("Your password").count()) === 0) return;
  await page.getByLabel("Your password").fill(ownPassword);
  await page.getByRole("button", { name: "Set up an authenticator app" }).click();
  await page.getByRole("button", { name: "Turn on" }).waitFor();
  const text = (await page.locator("main").innerText()).replaceAll(" ", "");
  const key = /\b[A-Z2-7]{16,}\b/.exec(text)[0];
  await page.getByLabel("6-digit code").fill(totp(key));
  await page.getByRole("button", { name: "Turn on" }).click();
  await page.getByRole("button", { name: "Remove" }).waitFor();
}

async function turnOffTwoStep(page) {
  await go(page, `${base}/account/security`);
  if ((await page.getByRole("button", { name: "Remove" }).count()) === 0) return;
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Set up an authenticator app" }).waitFor();
}

const round = (n) => Math.round(n * 100) / 100;

SHOTS.push(...moreShots({ go, app, base, settle, centre, label, cover }));

async function main() {
  const only = new Set(process.argv.slice(2));
  await mkdir(outDir, { recursive: true });
  let manifest = {};
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch {
    manifest = {};
  }

  // en-GB makes time fields show the 24-hour clock.
  const browser = await chromium.launch({
    args: ["--lang=en-GB"],
    env: { ...process.env, LANG: "en_GB.UTF-8", LC_ALL: "en_GB.UTF-8" },
  });
  const pages = {};
  const close = async (device) => {
    const page = pages[device];
    if (!page) return;
    delete pages[device];
    if (page.twoStep) await turnOffTwoStep(page);
    await page.context().close();
  };
  try {
    const failed = new Set();
    for (const shot of SHOTS) {
      if (shot.reuse && failed.has(shot.reuse)) {
        failed.add(shot.id);
        continue;
      }
      try {
        const wanted = only.size === 0 || only.has(shot.id);
        // A shot that a wanted shot builds on (directly or through others) runs too.
        const feeds = (id) =>
          SHOTS.some((s) => s.reuse === id && (only.size === 0 || only.has(s.id) || feeds(s.id)));
        const feedsWanted = feeds(shot.id);
        if (!wanted && !feedsWanted) continue;
        if (shot.localOnly && !local) throw new Error("saves something: local app only");
        // Neighbouring shots by the same person at the same property share a sign-in.
        const signedInAlready = shot.session && pages[shot.device]?.session === shot.session;
        if (!shot.reuse && !signedInAlready) {
          await close(shot.device);
          pages[shot.device] = await signIn(browser, shot);
          pages[shot.device].session = shot.session;
          pages[shot.device].twoStep = shot.twoStep;
        }
        const page = pages[shot.device];
        await shot.prepare(page);
        if (!wanted) continue;

        // The guide shows the product as a customer sees it, without the demo banner.
        await page.addStyleTag({
          content: "[data-demo-banner],nextjs-portal{display:none!important}",
        });
        await page.waitForTimeout(150);
        await hideLocalAddress(page);
        const { width, height } = DEVICES[shot.device].viewport;
        const boxes = [];
        for (const [i, locator] of shot.markers(page).entries()) {
          const box = await locator
            .first()
            .boundingBox({ timeout: 5000 })
            .catch(() => null);
          if (!box) throw new Error(`${shot.id}: marker ${i + 1} not found`);
          const x = Math.max(0, box.x);
          const y = Math.max(0, box.y);
          const w = Math.min(width, box.x + box.width) - x;
          const h = Math.min(height, box.y + box.height) - y;
          if (w <= 0 || h <= 0) throw new Error(`${shot.id}: marker ${i + 1} is off screen`);
          boxes.push({ x, y, w, h });
        }

        // On a computer, keep the part of the screen around the marked controls (with
        // some context) so the guide stays readable; a phone shows its whole screen.
        let clip = { x: 0, y: 0, width, height };
        if (shot.device === "desktop" && shot.crop !== false) {
          const pad = 140;
          // A window that is open (or another area the shot names) is kept whole.
          const keep = [...boxes];
          const focus = shot.focus
            ? await shot
                .focus(page)
                .first()
                .boundingBox()
                .catch(() => null)
            : null;
          if (focus)
            keep.push({
              x: focus.x + pad - 24,
              y: focus.y + pad - 24,
              w: focus.width - 2 * (pad - 24),
              h: focus.height - 2 * (pad - 24),
            });
          let x0 = Math.min(...keep.map((b) => b.x)) - pad;
          let y0 = Math.min(...keep.map((b) => b.y)) - pad;
          let x1 = Math.max(...keep.map((b) => b.x + b.w)) + pad;
          let y1 = Math.max(...keep.map((b) => b.y + b.h)) + pad;
          const minW = 960;
          const minH = 560;
          if (x1 - x0 < minW) {
            const c = (x0 + x1) / 2;
            x0 = c - minW / 2;
            x1 = c + minW / 2;
          }
          if (y1 - y0 < minH) {
            const c = (y0 + y1) / 2;
            y0 = c - minH / 2;
            y1 = c + minH / 2;
          }
          // `wide` keeps the whole width, for controls whose page title is far away.
          if (shot.wide) [x0, x1] = [0, width];
          // Shift back inside the screen, then clamp.
          if (x0 < 0) [x0, x1] = [0, x1 - x0];
          if (y0 < 0) [y0, y1] = [0, y1 - y0];
          if (x1 > width) [x0, x1] = [Math.max(0, x0 - (x1 - width)), width];
          if (y1 > height) [y0, y1] = [Math.max(0, y0 - (y1 - height)), height];
          clip = {
            x: Math.round(x0),
            y: Math.round(y0),
            width: Math.round(x1 - x0),
            height: Math.round(y1 - y0),
          };
        }
        const markers = boxes.map((b, i) => ({
          n: i + 1,
          x: round(((b.x - clip.x) / clip.width) * 100),
          y: round(((b.y - clip.y) / clip.height) * 100),
          w: round((b.w / clip.width) * 100),
          h: round((b.h / clip.height) * 100),
        }));
        // Crop a screenshot of the visible screen (marker boxes are in screen pixels).
        const scale = DEVICES[shot.device].deviceScaleFactor;
        const png = await sharp(await page.screenshot())
          .extract({
            left: clip.x * scale,
            top: clip.y * scale,
            width: clip.width * scale,
            height: clip.height * scale,
          })
          .png()
          .toBuffer();
        // The file name carries a short content hash, so a new screenshot is never
        // served from an old cached copy.
        const webp = await sharp(png).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
        const meta = { ...webp.info, size: webp.data.length };
        const hash = createHash("sha256").update(webp.data).digest("hex").slice(0, 8);
        const file = `${shot.id}.${hash}.webp`;
        for (const old of await readdir(outDir)) {
          if (old.startsWith(`${shot.id}.`) && old !== file) await rm(path.join(outDir, old));
        }
        await writeFile(path.join(outDir, file), webp.data);
        manifest[shot.id] = {
          src: `/help/${file}`,
          width: meta.width,
          height: meta.height,
          device: shot.device,
          markers,
        };
        console.log(
          `${shot.id}: ${meta.width}×${meta.height}, ${markers.length} markers, ${Math.round(meta.size / 1024)} KB`,
        );
        if (shot.cleanup) await shot.cleanup(page);
      } catch (error) {
        // HELP_KEEP_GOING=1 reports every failing shot in one run instead of stopping.
        if (!process.env.HELP_KEEP_GOING) throw error;
        failed.add(shot.id);
        if (process.env.HELP_DEBUG)
          await pages[shot.device]
            ?.screenshot({ path: path.join(outDir, `failed-${shot.id}.png`) })
            .catch(() => {});
        console.error(`FAILED ${shot.id}: ${error.message.split("\n")[0]}`);
      }
    }
  } finally {
    for (const device of Object.keys(pages)) await close(device).catch(console.error);
    await browser.close();
  }
  const sorted = Object.fromEntries(
    Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)),
  );
  await writeFile(manifestPath, `${JSON.stringify(sorted, null, 2)}\n`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
