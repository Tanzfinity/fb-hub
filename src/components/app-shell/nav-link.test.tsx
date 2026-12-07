import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BottomTabLink, SidebarLink } from "./nav-link";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/approvals" }));

const tab = (href: string, badge?: number) =>
  renderToStaticMarkup(
    <BottomTabLink item={{ href, label: "Approvals", icon: "approvals", badge }} />,
  );

describe("BottomTabLink", () => {
  it("marks the current tab as a turquoise pill with dark ink", () => {
    const html = tab("/app/x/approvals");
    expect(html).toContain('aria-current="page"');
    expect(html).toContain("bg-hero");
    expect(html).toContain("text-hero-foreground");
  });

  it("leaves other tabs muted", () => {
    const html = tab("/app/x/tasks");
    expect(html).not.toContain("aria-current");
    expect(html).not.toContain("bg-hero");
    expect(html).toContain("text-muted-foreground");
    expect(html).not.toContain("font-bold");
  });

  it("gives the label the tab's full width so long names such as Approvals fit at 360px", () => {
    const html = tab("/app/x/approvals");
    const label = html.match(/<span class="([^"]*)">Approvals/)?.[1] ?? "missing";
    expect(label).not.toMatch(/(^|\s)px-/);
    expect(label).toContain("text-[11px]");
  });

  it("shows the count as an ink pill and in words", () => {
    const html = tab("/app/x/tasks", 13);
    expect(html).toMatch(/<span [^>]*class="[^"]*bg-ink[^"]*"[^>]*>13<\/span>/);
    expect(html).toContain('<span class="sr-only"> (13)</span>');
  });
});

const row = (variant?: "list") =>
  renderToStaticMarkup(
    <SidebarLink
      item={{ href: "/app/x/tasks", label: "Tasks", icon: "tasks", badge: 4 }}
      variant={variant}
    />,
  );

describe("SidebarLink", () => {
  it("collapses to an icon in the sidebar", () => {
    expect(row()).toContain("collapsed:sr-only");
    expect(row()).toContain("collapsed:hidden");
  });

  it("always shows the label and count as a page list (More, Me)", () => {
    const html = row("list");
    expect(html).not.toContain("collapsed:");
    expect(html).toContain(">4</span>");
  });
});
