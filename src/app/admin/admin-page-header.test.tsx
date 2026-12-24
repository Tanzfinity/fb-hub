import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AdminPageHeader } from "./admin-page-header";

// The "?" panel has its own tests (page-help.test.tsx); here it stands in as a marker.
vi.mock("@/components/help/page-help", () => ({ PageHelp: () => <span data-page-help-stub /> }));

describe("AdminPageHeader", () => {
  it("renders one h1 without the old size", () => {
    const html = renderToStaticMarkup(<AdminPageHeader title="Today" />);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).not.toContain("text-4xl");
    expect(html).toMatch(/<h1[^>]*font-extrabold/);
    expect(html).toContain("text-[30px]");
    expect(html).toContain("lg:text-[46px]");
  });

  it("sits in the landing hero panel: white-to-sky wash, light-blue edge, soft shadow", () => {
    const html = renderToStaticMarkup(<AdminPageHeader title="Today" />);
    expect(html).toMatch(/data-page-header-card[^>]*class="[^"]*bg-\(image:--hero-wash\)/);
    expect(html).toMatch(/data-page-header-card[^>]*class="[^"]*shadow-card/);
    expect(html).toMatch(/data-page-header-card[^>]*class="[^"]*rounded-\[24px\]/);
    expect(html).not.toContain("before:");
    expect(html).not.toContain("page-accent");
  });

  it("shows an optional grey icon square (area dashboards, Option A)", () => {
    const html = renderToStaticMarkup(<AdminPageHeader title="Safety" icon={<svg data-x />} />);
    expect(html).toMatch(
      /data-page-header-icon[^>]*class="[^"]*bg-neutral-tint[^"]*text-foreground/,
    );
    expect(renderToStaticMarkup(<AdminPageHeader title="Tasks" />)).not.toContain(
      "data-page-header-icon",
    );
  });

  it("keeps the back link outside the card", () => {
    const html = renderToStaticMarkup(
      <AdminPageHeader title="Today" back={{ href: "/a", label: "Back" }} />,
    );
    expect(html.indexOf("<a ")).toBeLessThan(html.indexOf("data-page-header-card"));
  });

  it("lays out in one row from lg with wrapping actions", () => {
    const html = renderToStaticMarkup(
      <AdminPageHeader title="Today" actions={<button>Add</button>} />,
    );
    expect(html).toContain("lg:flex-row");
    expect(html).toMatch(/class="[^"]*flex-wrap[^"]*"[^>]*><button>Add/);
  });

  it("shows the eyebrow as a quiet line after the title, not a capital label above it", () => {
    const html = renderToStaticMarkup(<AdminPageHeader title="Run" eyebrow="Bar · 07/12/2026" />);
    expect(html.indexOf("Bar · 07/12/2026")).toBeGreaterThan(html.indexOf("<h1"));
    expect(html).not.toContain('class="eyebrow"');
    expect(html).toContain("text-muted-foreground");
  });

  it("styles the back link", () => {
    const html = renderToStaticMarkup(
      <AdminPageHeader title="Today" back={{ href: "/a", label: "Back" }} />,
    );
    expect(html).toMatch(/<a [^>]*class="[^"]*text-accent-text/);
  });

  it("shows the kicker above the title in small blue capitals", () => {
    const html = renderToStaticMarkup(
      <AdminPageHeader title="Rota" kicker="Sat 13 Dec · Oakmere" />,
    );
    expect(html.indexOf("Sat 13 Dec · Oakmere")).toBeLessThan(html.indexOf("<h1"));
    expect(html).toMatch(/data-page-header-kicker[^>]*class="[^"]*text-accent-text[^"]*uppercase/);
    expect(renderToStaticMarkup(<AdminPageHeader title="Rota" />)).not.toContain(
      "data-page-header-kicker",
    );
  });

  it("puts the last word of the title in the gradient without changing the text", () => {
    const html = renderToStaticMarkup(<AdminPageHeader title="Good morning, Alex" />);
    expect(html).toMatch(
      /<h1[^>]*>Good morning, <span data-gradient-word="true"[^>]*>Alex<\/span><\/h1>/,
    );
    const one = renderToStaticMarkup(<AdminPageHeader title="Approvals" />);
    expect(one).toMatch(/<h1[^>]*><span data-gradient-word="true"[^>]*>Approvals<\/span><\/h1>/);
  });

  it("renders the visual on the right and moves the actions under the description", () => {
    const html = renderToStaticMarkup(
      <AdminPageHeader
        title="Overview"
        description="Today at a glance"
        actions={<button>Open Briefing</button>}
        visual={<section data-visual />}
      />,
    );
    expect(html).toContain("data-page-header-visual");
    expect(html.indexOf("Today at a glance")).toBeLessThan(html.indexOf("Open Briefing"));
    expect(html.indexOf("Open Briefing")).toBeLessThan(html.indexOf("data-visual"));
  });

  it("puts the help button with the actions, and keeps it when there are no actions", () => {
    const html = renderToStaticMarkup(
      <AdminPageHeader title="Tasks" actions={<a href="/x">New</a>} />,
    );
    expect(html).toMatch(/<a href="\/x">New<\/a><span data-page-help-stub/);
    expect(renderToStaticMarkup(<AdminPageHeader title="Tasks" />)).toContain(
      "data-page-help-stub",
    );
  });
});
