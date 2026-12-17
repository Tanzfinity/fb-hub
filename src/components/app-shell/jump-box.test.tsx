import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { JumpBox } from "./jump-box";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));

const labels = {
  label: "Jump to a page or search",
  placeholder: "Jump to a page or search",
  shortcut: "Ctrl K",
  shortcutApple: "⌘ K",
  searchFor: "Search everything for “{q}”",
  noPages: "No pages match. Press Enter to search.",
};

const html = () =>
  renderToStaticMarkup(
    <JumpBox
      items={[{ label: "Timesheets", href: "/app/x/rota/timesheets", group: "People" }]}
      searchAction="/app/x/search"
      labels={labels}
    />,
  );

describe("JumpBox", () => {
  it("is a search form that works without JavaScript", () => {
    const markup = html();
    expect(markup).toMatch(/<form [^>]*action="\/app\/x\/search"/);
    expect(markup).toContain('role="search"');
    expect(markup.match(/role="combobox"/g)).toHaveLength(1);
    expect(markup).toMatch(/<input [^>]*name="q"/);
  });

  it("ties a label to the combobox and starts closed", () => {
    const markup = html();
    const id = markup.match(/<input [^>]*id="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(markup).toContain(`for="${id}"`);
    const input = markup.match(/<input [^>]*>/)?.[0] ?? "";
    expect(input).toContain('aria-expanded="false"');
    expect(input).toContain('aria-autocomplete="list"');
    const listId = input.match(/aria-controls="([^"]+)"/)?.[1];
    expect(markup).toMatch(new RegExp(`<ul [^>]*id="${listId}"[^>]*role="listbox"[^>]*hidden`));
  });
});

describe("SearchPopover", () => {
  it("is a 44px-tall Search… box with the shortcut that discloses the same jump box", async () => {
    const { SearchPopover } = await import("./jump-box");
    const markup = renderToStaticMarkup(
      <SearchPopover
        buttonLabel="Search"
        boxText="Search…"
        items={[{ label: "Timesheets", href: "/app/x/rota/timesheets", group: "People" }]}
        searchAction="/app/x/search"
        labels={labels}
      />,
    );
    const button = markup.match(/<button[^>]*>/)?.[0] ?? "";
    expect(button).toContain('aria-expanded="false"');
    expect(button).toContain('aria-label="Search"');
    expect(button).toContain("glass-button");
    expect(button).toContain("h-11");
    const whole = markup.slice(markup.indexOf("<button"), markup.indexOf("</button>"));
    expect(whole).toContain("Search…");
    expect(whole).toMatch(/<kbd[^>]*>Ctrl K<\/kbd>/);
    const id = button.match(/aria-controls="([^"]+)"/)?.[1] ?? "missing";
    const panel = markup.slice(markup.indexOf(`id="${id}"`) - 60);
    expect(panel).toMatch(/^.*<div[^>]*hidden=""/);
    expect(panel).toContain('role="combobox"');
  });

  it("takes the band look in the header (buttonClassName replaces the clear glass)", async () => {
    const { SearchPopover } = await import("./jump-box");
    const markup = renderToStaticMarkup(
      <SearchPopover
        buttonLabel="Search"
        boxText="Search…"
        items={[]}
        searchAction="/app/x/search"
        labels={labels}
        buttonClassName="band-control"
      />,
    );
    const button = markup.match(/<button[^>]*>/)?.[0] ?? "";
    expect(button).toContain("band-control");
    expect(button).not.toContain("glass-button");
  });
  it("comes as the large 12b box: full width, 56px tall, words and shortcut at every width", async () => {
    const { SearchPopover } = await import("./jump-box");
    const markup = renderToStaticMarkup(
      <SearchPopover
        size="large"
        buttonLabel="Search"
        boxText="Search pages, people and records"
        items={[]}
        searchAction="/app/x/search"
        labels={labels}
        buttonClassName="command-search"
      />,
    );
    const button = markup.match(/<button[^>]*>/)?.[0] ?? "";
    expect(button).toContain("h-14");
    expect(button).toContain("w-full");
    expect(button).toContain("command-search");
    expect(button).not.toContain("lg:w-60");
    const whole = markup.slice(markup.indexOf("<button"), markup.indexOf("</button>"));
    expect(whole).toContain("Search pages, people and records");
    expect(whole).not.toMatch(/hidden[^"]*lg:inline/);
    // The panel opens under the box, as wide as it.
    expect(markup).toMatch(/<div[^>]*class="[^"]*left-0[^"]*w-full/);
  });
});
