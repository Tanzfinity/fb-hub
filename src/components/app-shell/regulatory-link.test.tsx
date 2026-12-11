import { prerender } from "react-dom/static";
import { describe, expect, it } from "vitest";
import { RegulatoryLink } from "./regulatory-link";

async function html(node: React.ReactNode) {
  const { prelude } = await prerender(node);
  return new Response(prelude).text();
}
const props = {
  href: "/app/x/regulatory",
  label: "Regulatory Intelligence",
  countLabel: ", {count} to review",
  className: "",
};

describe("RegulatoryLink", () => {
  it("says the count in words and shows the badge once it arrives", async () => {
    const count = new Promise<number | null>((r) => setTimeout(() => r(3), 5));
    const markup = await html(<RegulatoryLink {...props} count={count} />);
    expect(markup).toContain('href="/app/x/regulatory"');
    expect(markup).toContain("Regulatory Intelligence, 3 to review");
    expect(markup).toContain(">3</span>");
  });
  it("caps the badge at 9+", async () => {
    expect(await html(<RegulatoryLink {...props} count={Promise.resolve(14)} />)).toContain(
      ">9+</span>",
    );
  });
  it("shows no badge for 0 or when the count could not be read", async () => {
    for (const n of [0, null]) {
      const markup = await html(<RegulatoryLink {...props} count={Promise.resolve(n)} />);
      expect(markup).not.toContain("to review");
      expect(markup).not.toContain("bg-danger-solid");
    }
  });
});
