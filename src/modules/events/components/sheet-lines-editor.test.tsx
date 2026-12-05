import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { SheetLinesEditor } from "./sheet-lines-editor";
import type { LineDraft } from "../sheet-lines";

const line = (over: Partial<LineDraft>): LineDraft => ({
  key: 1,
  section: "food",
  at_time: "",
  description: "Line",
  quantity: "4",
  price: "",
  notes: "",
  ...over,
});
const lines: LineDraft[] = [
  line({ key: 1, id: "a", priced: true, description: "Priced" }),
  line({ key: 2, id: "b", description: "Unpriced" }),
];
const LOCK = "Priced line — only an events manager can remove it or change the quantity.";

function render(lockPriced: boolean) {
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      <SheetLinesEditor
        lines={lines}
        showPrices={false}
        lockPriced={lockPriced}
        onChange={() => {}}
      />
    </NextIntlClientProvider>,
  );
  // No DOM in this test environment: find the opening tag by its id or aria-label.
  const disabled = (needle: string) => {
    const tag = html.match(new RegExp(`<(?:input|button)[^>]*${needle}[^>]*>`));
    if (!tag) throw new Error(`not found: ${needle}`);
    return /\sdisabled(=|\s|>)/.test(tag[0]);
  };
  return { html, disabled };
}

describe("SheetLinesEditor lock", () => {
  it("locks the quantity and delete of priced lines for writers, with the lock note", () => {
    const { html, disabled } = render(true);
    expect(disabled('id="l-qty-1')).toBe(true);
    expect(disabled('aria-label=\"Remove line 1\"')).toBe(true);
    expect(disabled('id="l-qty-2')).toBe(false);
    expect(disabled('aria-label="Remove line 2"')).toBe(false);
    expect(html.split(LOCK).length - 1).toBe(1);
    // Time, wording and notes stay editable on the priced line.
    expect(disabled('id="l-desc-1')).toBe(false);
    expect(disabled('id="l-time-1')).toBe(false);
    expect(disabled('id="l-notes-1')).toBe(false);
  });
  it("locks nothing for managers", () => {
    const { html, disabled } = render(false);
    expect(disabled('id="l-qty-1')).toBe(false);
    expect(disabled('aria-label=\"Remove line 1\"')).toBe(false);
    expect(html).not.toContain(LOCK);
  });
});
