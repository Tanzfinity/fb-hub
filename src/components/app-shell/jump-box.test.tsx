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
  it("is a 44px-tall Search… box, plain, that discloses the same jump box", async () => {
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
    expect(button).not.toMatch(/glass-button|border-input/);
    expect(button).toContain("h-11");
    const whole = markup.slice(markup.indexOf("<button"), markup.indexOf("</button>"));
    expect(whole).toContain("Search…");
    expect(whole).not.toMatch(/<kbd|<svg/);
    const id = button.match(/aria-controls="([^"]+)"/)?.[1] ?? "missing";
    const panel = markup.slice(markup.indexOf(`id="${id}"`) - 60);
    expect(panel).toMatch(/^.*<div[^>]*hidden=""/);
    expect(panel).toContain('role="combobox"');
  });

  it("is the word Search below 1024 px and a white box with words above (the owner's picture)", async () => {
    const { SearchPopover } = await import("./jump-box");
    const markup = renderToStaticMarkup(
      <SearchPopover
        buttonLabel="Search"
        boxText="Search pages, people and records"
        items={[]}
        searchAction="/app/x/search"
        labels={labels}
      />,
    );
    const button = markup.match(/<button[^>]*>/)?.[0] ?? "";
    expect(button).toContain("h-11");
    expect(button).toContain("lg:w-full");
    expect(button).toContain("lg:bg-surface");
    expect(button).toContain('aria-keyshortcuts="Control+K Meta+K"');
    expect(markup).toMatch(/class="lg:hidden">Search</);
    expect(markup).toMatch(/class="[^"]*max-lg:hidden">Search pages, people and records/);
  });
});
