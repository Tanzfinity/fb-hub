import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/components/action-centre/action-list", () => ({ ActionList: () => null }));
vi.mock("./section-count", () => ({ SectionCount: () => null }));

const { SectionsCard } = await import("./area-dashboard");

describe("SectionsCard (FINAL-area boards)", () => {
  it("puts each section's icon in a grey rounded square (Option A: area colours stay in the menu)", async () => {
    const html = renderToStaticMarkup(
      await SectionsCard({
        sections: [{ href: "/app/x/tasks", label: "Tasks", icon: "tasks" } as never],
      }),
    );
    const icon = html.match(/<span class="([^"]*bg-neutral-tint[^"]*)"/)?.[1] ?? "";
    expect(icon).toContain("text-foreground");
    expect(html).not.toContain("--area-soft");
    expect(icon).toContain("rounded-[10px]");
    expect(html).toContain(">Tasks<");
  });

  it("is a feature card with a strip and its hint (landing style, L4)", async () => {
    const html = renderToStaticMarkup(
      await SectionsCard({
        sections: [{ href: "/app/x/tasks", label: "Tasks", icon: "tasks" } as never],
      }),
    );
    expect(html).toMatch(/<section data-strip="\d"/);
    expect(html).toContain("sectionsTitle");
    expect(html).toContain("sectionsHint");
  });
});
