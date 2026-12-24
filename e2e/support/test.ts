import { test as base, type Page } from "@playwright/test";

/**
 * Playwright's `test`, with one addition: after `goto` or `reload`, wait until the streamed parts of the page
 * are in place. Until then React keeps them in hidden `<div id="S:…">` boxes, and for a moment a
 * sentence can be on the page twice (one copy hidden), which `getByText` refuses.
 */
let patched = false;
function waitForStreamedParts(page: Page) {
  if (patched) return;
  patched = true;
  const proto = Object.getPrototypeOf(page) as Page;
  const settle = (on: Page) =>
    on
      .waitForFunction(() => !document.querySelector('div[hidden][id^="S:"]'), undefined, {
        timeout: 5_000,
      })
      .catch(() => {});
  const { goto, reload } = proto;
  proto.goto = async function (this: Page, ...args: Parameters<Page["goto"]>) {
    const response = await goto.apply(this, args);
    await settle(this);
    return response;
  };
  proto.reload = async function (this: Page, ...args: Parameters<Page["reload"]>) {
    const response = await reload.apply(this, args);
    await settle(this);
    return response;
  };
}

export const test = base.extend<{ settled: void }>({
  settled: [
    async ({ page }, use) => {
      waitForStreamedParts(page);
      await use();
    },
    { auto: true },
  ],
});
