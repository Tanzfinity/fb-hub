import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { PageHelp, stepBody } from "./page-help";

let pathname = "/app/oakmere/stock";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

function html(path: string) {
  pathname = path;
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={{ help: messages.help }}>
      <PageHelp />
    </NextIntlClientProvider>,
  );
}

describe("PageHelp", () => {
  it("shows a labelled help button and the page's guide in a dialog", () => {
    const out = html("/app/oakmere/stock/items/1");
    expect(out).toContain("data-page-help");
    expect(out).toContain('<span class="sr-only">Help for this page</span>');
    expect(out).toMatch(/<dialog[^>]*aria-labelledby=/);
    expect(out).toContain(messages.help.guides["count-your-stock"].title);
    expect(out).toContain('href="/help/count-your-stock"');
  });

  it("drops screenshot markers and keeps bold text", () => {
    const out = html("/app/oakmere");
    expect(out).not.toContain("<m>");
    expect(out).toContain('<strong class="font-semibold">Overview</strong>');
  });

  it("renders nothing on a page without a guide", () => {
    expect(html("/app/oakmere/settings/roles/1")).toBe("");
    expect(html("/admin")).toBe("");
  });

  it("removes a marker with the space before it", () => {
    const out = renderToStaticMarkup(
      <p>{stepBody("Use <b>Count stock</b> <m>2</m>, then save.")}</p>,
    );
    expect(out).toBe('<p>Use <strong class="font-semibold">Count stock</strong>, then save.</p>');
  });
});
