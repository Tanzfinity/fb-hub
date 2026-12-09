import { prerender } from "react-dom/static";
import { describe, expect, it } from "vitest";
import { ItemCount, LiveCountsProvider } from "./live-badge";

/** Renders to HTML, waiting for any count still on its way (as the streamed page does). */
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

  it("fills in the Approvals count once it arrives", async () => {
    const count = new Promise<number | null>((resolve) => setTimeout(() => resolve(7), 5));
    const markup = await html(
      <LiveCountsProvider approvals={count}>
        <ItemCount item={{ liveBadge: "approvals" }}>{draw}</ItemCount>
      </LiveCountsProvider>,
    );
    expect(markup).toContain("count 7");
  });

  it("shows no badge when the count could not be read, is 0, or was not started", async () => {
    for (const approvals of [Promise.resolve(null), Promise.resolve(0), null]) {
      const markup = await html(
        <LiveCountsProvider approvals={approvals}>
          <ItemCount item={{ liveBadge: "approvals" }}>{draw}</ItemCount>
        </LiveCountsProvider>,
      );
      expect(markup).toContain("none");
      expect(markup).not.toContain("count");
    }
  });
});
