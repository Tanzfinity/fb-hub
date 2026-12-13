import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { HeaderPins } from "./header-pins";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/today" }));
vi.mock("./live-badge", () => ({
  ItemCount: ({ children }: { children: (n: number) => React.ReactNode }) => children(0),
}));

const pins = [
  { href: "/app/x", label: "Overview", icon: "home", exact: true },
  { href: "/app/x/today", label: "Today", icon: "today" },
] as never;

describe("HeaderPins on the band", () => {
  it("raises the open page as a white pill with navy text", () => {
    const html = renderToStaticMarkup(<HeaderPins pins={pins} label="Pinned" />);
    const today = html.match(/<a[^>]*aria-current="page"[^>]*>/)?.[0] ?? "";
    expect(today).toContain("band-pill");
  });

  it("shows the other pins in white text on a see-through strip (no light strip behind)", () => {
    const html = renderToStaticMarkup(<HeaderPins pins={pins} label="Pinned" />);
    const overview = html.match(/<a(?![^>]*aria-current)[^>]*>/)?.[0] ?? "";
    expect(overview).toContain("text-white");
    expect(html).not.toContain("bg-surface-muted");
    expect(html).toMatch(/<ul[^>]*class="[^"]*band-strip/);
  });
});
