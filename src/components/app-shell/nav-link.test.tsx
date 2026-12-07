import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BottomTabLink } from "./nav-link";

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
    expect(html).toContain("rounded-2xl");
  });

  it("leaves other tabs muted", () => {
    const html = tab("/app/x/tasks");
    expect(html).not.toContain("aria-current");
    expect(html).not.toContain("bg-hero");
    expect(html).toContain("text-muted-foreground");
  });

  it("shows the count as an ink pill and in words", () => {
    const html = tab("/app/x/tasks", 13);
    expect(html).toMatch(/<span [^>]*class="[^"]*bg-ink[^"]*"[^>]*>13<\/span>/);
    expect(html).toContain('<span class="sr-only"> (13)</span>');
  });
});
