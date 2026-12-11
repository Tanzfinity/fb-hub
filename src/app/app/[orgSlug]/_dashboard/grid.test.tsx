import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OverviewGrid } from "./grid";
import { DASHBOARD_DEFAULT_WIDE } from "./layout";
import type { DashCard } from "./registry";

const card = (key: string, slot: string) => ({ key, slot }) as unknown as DashCard;
const CARDS = [
  card("header", "head"),
  card("health", "kpi-main"),
  card("assistant", "assistant"),
  card("priorities", "plan-main"),
];
const html = (props: Partial<React.ComponentProps<typeof OverviewGrid>>) =>
  renderToStaticMarkup(
    <OverviewGrid cards={CARDS} render={(c) => <p data-card={c.key} />} {...props} />,
  );
const order = (markup: string) => [...markup.matchAll(/data-card="([^"]+)"/g)].map((m) => m[1]);

describe("OverviewGrid", () => {
  it("keeps the board's arrangement when the person has not chosen an order", () => {
    expect(order(html({}))).toEqual(["header", "assistant", "health", "priorities"]);
  });

  it("follows the person's own order on every screen, header first, in a two-column flow", () => {
    const markup = html({
      desktopOrder: ["priorities", "health", "assistant"],
      wide: ["assistant"],
    });
    expect(order(markup)).toEqual(["header", "priorities", "health", "assistant"]);
    expect(markup).toContain("data-custom-grid");
    expect(markup).toMatch(/md:grid-cols-2/);
    // Full-width cards span both columns; half-width ones do not.
    expect(markup).toMatch(/<div class="[^"]*md:col-span-2[^"]*"><p data-card="assistant"/);
    expect(markup).not.toMatch(/<div class="[^"]*md:col-span-2[^"]*"><p data-card="health"/);
  });

  it("makes the Assistant, Needs you now and More for today full width by default", () => {
    expect([...DASHBOARD_DEFAULT_WIDE]).toEqual(["assistant", "needs_you_now", "more"]);
  });
});
