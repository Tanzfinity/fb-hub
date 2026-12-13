import { prerender } from "react-dom/static";
import { describe, expect, it, vi } from "vitest";
import { RegulatoryButton } from "./regulatory-button";
import { HEADER_LABELS } from "./test-header-labels";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x" }));

async function html(node: React.ReactNode) {
  const { prelude } = await prerender(node);
  return new Response(prelude).text();
}
const props = {
  base: "/app/x/regulatory",
  label: "Regulatory Intelligence",
  countLabel: ", {count} to review",
  labels: HEADER_LABELS,
};

describe("RegulatoryButton", () => {
  it("is a pale navy tinted-glass pill with its label, and says the count to screen readers", async () => {
    const markup = await html(<RegulatoryButton {...props} count={Promise.resolve(3)} />);
    expect(markup).toMatch(/class="[^"]*glass-tint tint-ink/);
    expect(markup).not.toContain("gloss-regulatory");
    expect(markup).toContain(">Regulatory<");
    expect(markup).toContain("Regulatory Intelligence, 3 to review");
    expect(markup).toContain(">3</span>");
    expect(markup).toContain('aria-expanded="false"');
  });

  it("takes the band look in the header (buttonClassName replaces the tinted glass)", async () => {
    const markup = await html(
      <RegulatoryButton {...props} count={Promise.resolve(3)} buttonClassName="band-control" />,
    );
    const button = markup.match(/<button[^>]*>/)?.[0] ?? "";
    expect(button).toContain("band-control");
    expect(button).not.toContain("tint-ink");
  });

  it("shows no badge for 0 or when the count could not be read", async () => {
    for (const n of [0, null]) {
      const markup = await html(<RegulatoryButton {...props} count={Promise.resolve(n)} />);
      expect(markup).not.toMatch(/>\d+<\/span>/);
    }
  });

  it("opens a dropdown in the area-menu design with its four pages", async () => {
    const markup = await html(
      <RegulatoryButton {...props} count={Promise.resolve(1)} initialOpen />,
    );
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('href="/app/x/regulatory"');
    expect(markup).toContain('href="/app/x/regulatory?tab=library"');
    expect(markup).toContain('href="/app/x/regulatory/licences"');
    expect(markup).toContain('href="/app/x/regulatory/settings"');
    expect(markup).toContain("Open Regulatory Intelligence");
    expect(markup).toContain("Guidance to help you plan, not legal advice.");
  });
});
