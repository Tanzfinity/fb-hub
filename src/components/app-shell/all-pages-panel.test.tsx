import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AllPagesMenu } from "./all-pages-panel";
import { headerAreas } from "./header-areas";
import { flattenNav } from "./nav-model";
import { HEADER_LABELS } from "./test-header-labels";
import { NAV_FIXTURES, buildNavFixture } from "./test-nav-model";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/rota" }));

const owner = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"], undefined, { soon: true });
const staff = buildNavFixture(NAV_FIXTURES["(b) frontline staff with a few modules"]);

const html = (model = owner, open = true) =>
  renderToStaticMarkup(
    <AllPagesMenu
      model={model}
      areas={headerAreas(model, HEADER_LABELS.names)}
      labels={HEADER_LABELS}
      initialOpen={open}
    />,
  );
const esc = (s: string) => s.replace(/&/g, "&amp;");
const panel = (markup: string) => markup.slice(markup.indexOf('role="dialog"'));

describe("AllPagesMenu", () => {
  it("All pages lists every area's pages in the dropdown design", () => {
    const closed = html(owner, false);
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).toContain("All pages");
    expect(closed).not.toContain('role="dialog"');

    const markup = panel(html());
    const areas = headerAreas(owner, HEADER_LABELS.names);
    for (const a of areas) {
      expect(markup).toContain(`area-${a.key}`);
      expect(markup).toContain(esc(HEADER_LABELS.names[a.key]));
      for (const p of a.pages) expect(markup).toContain(`href="${p.href}"`);
    }
    // Same row design as an area dropdown: icon tile in the area's tint, bold name.
    expect(markup).toContain("bg-(--area-soft)");
  });

  it("Soon areas are shown, not as links, to managers only (as today)", () => {
    const soon = owner.entries.filter((e) => e.kind === "soon");
    expect(soon.length).toBeGreaterThan(0);
    const markup = panel(html());
    for (const s of soon) {
      expect(markup).toContain(`data-soon="${s.key}"`);
      const row = markup.match(new RegExp(`<li[^>]*data-soon="${s.key}"[\\s\\S]*?</li>`))?.[0];
      expect(row).toContain(esc(s.label));
      expect(row).toContain("Soon");
      expect(row).not.toContain("<a ");
    }
    expect(panel(html(staff))).not.toContain("data-soon");
  });

  it("the footer has Properties & departments, Settings & permissions and Help when permitted", () => {
    const markup = panel(html());
    const foot = markup.slice(markup.indexOf("data-all-pages-footer"));
    expect(foot).toContain("Your business");
    for (const item of owner.footer) expect(foot).toContain(`href="${item.href}"`);
    expect(owner.footer.map((i) => i.icon)).toEqual(["properties", "settings", "help"]);
  });

  it("frontline staff without settings permission see only Help", () => {
    expect(staff.footer.map((i) => i.icon)).toEqual(["help"]);
    const foot = panel(html(staff)).split("data-all-pages-footer")[1] ?? "";
    expect(foot).toContain('href="/help"');
    expect(foot).not.toContain("/settings");
    // Every page the person can open is still listed.
    for (const p of flattenNav(staff).filter((p) => p.href !== "/app/x"))
      expect(panel(html(staff))).toContain(`href="${p.href}"`);
  });
});

describe("All pages, approved board (owner, 12/12/2026)", () => {
  const ready = {
    status: "ready" as const,
    total: 9,
    urgent: 8,
    areas: {
      people: [
        {
          title: "Ellie Collins annual leave",
          detail: "Decide by today",
          href: "/app/x/requests",
          urgent: true,
        },
      ],
    },
  };
  const open = () =>
    panel(
      renderToStaticMarkup(
        <AllPagesMenu
          model={owner}
          areas={headerAreas(owner, HEADER_LABELS.names)}
          labels={HEADER_LABELS}
          initialOpen
          initialNeeds={ready}
        />,
      ),
    );

  it("has a page search and the summary of what needs you", () => {
    const markup = open();
    expect(markup).toContain('type="search"');
    expect(markup).toContain("Type to find a page…");
    expect(markup).toContain("9 things need you · 8 urgent");
  });

  it("each area card has a Dashboard link and its own Needs you", () => {
    const markup = open();
    const people = markup.slice(markup.indexOf('data-area-card="people"'));
    const card = people.slice(0, people.indexOf("</section>"));
    expect(card).toContain("Dashboard");
    expect(card).toContain("Needs you");
    expect(card).toContain("Ellie Collins annual leave");
    expect(card).toContain("text-danger");
    const other = headerAreas(owner, HEADER_LABELS.names).find((a) => a.key !== "people")!;
    const quiet = markup.slice(markup.indexOf(`data-area-card="${other.key}"`));
    expect(quiet.slice(0, quiet.indexOf("</section>"))).toContain("Nothing needs you here");
  });

  it("filters pages by name or line", async () => {
    const { filterAreas } = await import("./all-pages-panel");
    const areas = headerAreas(owner, HEADER_LABELS.names);
    const hit = filterAreas(areas, "rota", HEADER_LABELS.lines);
    expect(hit.map((a) => a.key)).toContain("people");
    expect(hit.find((a) => a.key === "people")?.pages.map((p) => p.icon)).toEqual(["rota"]);
    expect(filterAreas(areas, "zzzz", HEADER_LABELS.lines)).toEqual([]);
    expect(filterAreas(areas, "  ", HEADER_LABELS.lines)).toEqual(areas);
  });
});
