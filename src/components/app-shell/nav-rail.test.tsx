import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NavRail } from "./nav-rail";
import { testNavModel as model } from "./test-nav-model";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/rota" }));

const html = () =>
  renderToStaticMarkup(
    <NavRail
      model={model}
      home="/app/x"
      labels={{ main: "Main", brand: "Taventra Hub", newTab: "(opens in a new tab)" }}
    />,
  );

const groups = model.entries.flatMap((e) => (e.kind === "group" ? [e] : []));
const triggers = (markup: string) =>
  markup.match(/<button[^>]*aria-haspopup[^>]*>.*?<\/button>/g) ?? [];

describe("NavRail", () => {
  it("is a 72 px navy rail shown from 768 to 1279 px, with a turquoise focus ring", () => {
    const root = html().match(/^<div[^>]*>/)?.[0] ?? "";
    expect(root).toContain("data-rail");
    expect(root).toContain("w-[72px]");
    expect(root).toContain("bg-sidebar");
    expect(root).toContain("crystal-glass");
    expect(root).toContain("md:flex");
    expect(root).toContain("xl:hidden");
    expect(root).toContain("[--ring:var(--accent)]");
    expect(root).toContain("print:hidden");
  });

  it("links the brand mark home with the product name", () => {
    expect(html()).toMatch(
      /<a [^>]*aria-label="Taventra Hub"[^>]*href="\/app\/x"|<a [^>]*href="\/app\/x"[^>]*aria-label="Taventra Hub"/,
    );
  });

  it("gives every group an icon button that opens a fly-out, named by the group", () => {
    const buttons = triggers(html());
    expect(buttons).toHaveLength(groups.length);
    for (const [i, g] of groups.entries()) {
      expect(buttons[i]).toContain('aria-haspopup="dialog"');
      expect(buttons[i]).toContain('aria-expanded="false"');
      expect(buttons[i]).toContain(`<span class="sr-only">${g.label.replace("&", "&amp;")}`);
    }
    // Approvals sits in Operations: its count shows on the closed group's icon, in words too.
    const operations = buttons[groups.findIndex((g) => g.key === "operations")];
    expect(operations).toContain('<span class="sr-only"> (13)</span>');
    // The group holding the current page is lit and says so.
    const people = buttons[groups.findIndex((g) => g.key === "people")];
    expect(people).toContain('aria-current="true"');
    expect(people).toContain("bg-sidebar-active");
  });

  it("links Overview, one-page groups, single pages and the foot directly, each with a name", () => {
    const markup = html();
    const direct = [
      ...model.pinned,
      ...model.entries.flatMap((e) => (e.kind === "link" ? [e.item] : [])),
      ...model.singles,
      ...model.footer,
    ];
    for (const item of direct) {
      expect(markup).toContain(`href="${item.href}"`);
      expect(markup).toContain(`<span class="sr-only">${item.label.replace("&", "&amp;")}`);
    }
    expect(markup).toContain('<span class="sr-only"> (13)</span>');
  });
});
