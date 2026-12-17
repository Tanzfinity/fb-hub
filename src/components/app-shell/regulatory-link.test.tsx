import { prerender } from "react-dom/static";
import { describe, expect, it } from "vitest";
import { RegulatoryLink } from "./regulatory-link";
import { LiveCountsProvider } from "./live-badge";

async function html(node: React.ReactNode) {
  const { prelude } = await prerender(node);
  return new Response(prelude).text();
}
/** The live Regulatory count, as the shell's provider gives it (null: could not be read). */
const counted = (n: number | null) => (
  <LiveCountsProvider value={{ regulatory: n }}>
    <RegulatoryLink {...props} />
  </LiveCountsProvider>
);
const props = {
  href: "/app/x/regulatory",
  label: "Regulatory Intelligence",
  countLabel: ", {count} to review",
  className: "",
};

describe("RegulatoryLink", () => {
  it("says the count in words and shows the badge once it arrives", async () => {
    const markup = await html(counted(3));
    expect(markup).toContain('href="/app/x/regulatory"');
    expect(markup).toContain("Regulatory Intelligence, 3 to review");
    expect(markup).toContain(">3</span>");
  });
  it("caps the badge at 9+", async () => {
    expect(await html(counted(14))).toContain(">9+</span>");
  });
  it("shows no badge for 0 or when the count could not be read", async () => {
    for (const n of [0, null]) {
      const markup = await html(counted(n));
      expect(markup).not.toContain("to review");
      expect(markup).not.toContain("bg-danger-solid");
    }
  });
});
