import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/components/action-centre/action-list", () => ({ ActionList: () => null }));
vi.mock("./section-count", () => ({ SectionCount: () => null }));

const { SectionsCard } = await import("./area-dashboard");

describe("SectionsCard (FINAL-area boards)", () => {
  it("puts each section's icon in a rounded square in the area's soft tint and ink", async () => {
    const html = renderToStaticMarkup(
      await SectionsCard({
        sections: [{ href: "/app/x/tasks", label: "Tasks", icon: "tasks" } as never],
      }),
    );
    const icon = html.match(/<span class="([^"]*bg-\(--area-soft\)[^"]*)"/)?.[1] ?? "";
    expect(icon).toContain("text-(--area-ink)");
    expect(icon).toContain("rounded-[10px]");
    expect(html).toContain(">Tasks<");
  });
});
