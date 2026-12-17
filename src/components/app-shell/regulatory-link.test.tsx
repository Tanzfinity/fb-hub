import { prerender } from "react-dom/static";
import { describe, expect, it } from "vitest";
import { RegulatoryLink } from "./regulatory-link";
import { LiveCountsProvider } from "./live-badge";

async function html(node: React.ReactNode) {
  const { prelude } = await prerender(node);
  return new Response(prelude).text();
}
const props = {
  href: "/app/x/regulatory",
  label: "Regulatory",
  countLabel: "Regulatory ({count} to review)",
  className: "band-control",
};
/** The live Regulatory count, as the shell's provider gives it (null: could not be read). */
const counted = (n: number | null) => (
  <LiveCountsProvider value={{ regulatory: n }}>
    <RegulatoryLink {...props} />
  </LiveCountsProvider>
);

describe("RegulatoryLink (top bar, 12b)", () => {
  it("links to Regulatory, says the count in words and shows the badge", async () => {
    const markup = await html(counted(3));
    expect(markup).toContain('href="/app/x/regulatory"');
    expect(markup).toContain('aria-label="Regulatory (3 to review)"');
    expect(markup).toContain(">3</span>");
    expect(markup).toContain("band-control");
  });
  it("caps the badge at 99+", async () => {
    expect(await html(counted(140))).toContain(">99+</span>");
  });
  it("shows no badge for 0 or when the count could not be read", async () => {
    for (const n of [0, null]) {
      const markup = await html(counted(n));
      expect(markup).toContain('aria-label="Regulatory"');
      expect(markup).not.toContain("bg-danger-solid");
    }
  });
});
