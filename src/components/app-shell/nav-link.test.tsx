import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SidebarLink } from "./nav-link";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/approvals" }));

const row = () =>
  renderToStaticMarkup(
    <SidebarLink item={{ href: "/app/x/tasks", label: "Tasks", icon: "tasks", badge: 4 }} />,
  );

describe("SidebarLink", () => {
  it("shows the label and count as a page list (More, Me), never icon-only", () => {
    const html = row();
    expect(html).not.toContain("collapsed:");
    expect(html).toMatch(/<span aria-hidden="true" class="[^"]*bg-ink[^"]*">4<\/span>/);
  });
});
