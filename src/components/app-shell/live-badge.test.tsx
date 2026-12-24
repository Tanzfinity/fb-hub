import { prerender } from "react-dom/static";
import { describe, expect, it } from "vitest";
import { ItemCount, LiveCountsProvider } from "./live-badge";

/** Renders to HTML. */
async function html(node: React.ReactNode) {
  const { prelude } = await prerender(node);
  return new Response(prelude).text();
}
const draw = (n: number | undefined) => (n ? <b>{`count ${n}`}</b> : <i>none</i>);

describe("ItemCount", () => {
  it("shows a fixed badge as given, and nothing for none or 0", async () => {
    expect(await html(<ItemCount item={{ badge: 4 }}>{draw}</ItemCount>)).toContain("count 4");
    expect(await html(<ItemCount item={{}}>{draw}</ItemCount>)).toContain("none");
    expect(await html(<ItemCount item={{ badge: 0 }}>{draw}</ItemCount>)).toContain("none");
  });

  it("shows the Regulatory count once it has arrived", async () => {
    const markup = await html(
      <LiveCountsProvider value={{ regulatory: 7 }}>
        <ItemCount item={{ liveBadge: "regulatory" }}>{draw}</ItemCount>
      </LiveCountsProvider>,
    );
    expect(markup).toContain("count 7");
  });

  it("shows no badge while loading, when the count could not be read, or is 0", async () => {
    for (const value of [{}, { regulatory: null }, { regulatory: 0 }]) {
      const markup = await html(
        <LiveCountsProvider value={value}>
          <ItemCount item={{ liveBadge: "regulatory" }}>{draw}</ItemCount>
        </LiveCountsProvider>,
      );
      expect(markup).toContain("none");
      expect(markup).not.toContain("count");
    }
  });
});
