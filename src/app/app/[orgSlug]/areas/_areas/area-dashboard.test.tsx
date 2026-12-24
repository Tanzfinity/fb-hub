import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/components/action-centre/action-list", () => ({ ActionList: () => null }));
vi.mock("./section-count", () => ({ SectionCount: () => null }));

const { SectionsCard } = await import("./area-dashboard");

describe("SectionsCard", () => {
  it("is one box of plain links with its hint: no symbols", async () => {
    const html = renderToStaticMarkup(
      await SectionsCard({
        sections: [{ href: "/app/x/tasks", label: "Tasks", icon: "tasks" } as never],
      }),
    );
    expect(html).toContain('href="/app/x/tasks"');
    expect(html).toContain("Tasks");
    expect(html).toContain("sectionsTitle");
    expect(html).toContain("sectionsHint");
    expect(html).not.toContain("<svg");
  });
});
