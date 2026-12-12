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

  it("on phones shows only the person's phone cards, in their order, header first", () => {
    const markup = html({ phoneCards: ["priorities", "assistant"] });
    const wrap = (key: string) =>
      markup.match(new RegExp(`<div class="([^"]*)"[^>]*><p data-card="${key}"`))?.[1] ?? "";
    expect(wrap("header")).not.toContain("max-md:hidden");
    expect(wrap("health")).toContain("max-md:hidden");
    expect(wrap("priorities")).not.toContain("max-md:hidden");
    expect(wrap("priorities")).toContain("order-1");
    expect(wrap("assistant")).toContain("order-2");
  });

  it("marks cards left off the phone so their links can be hidden there", () => {
    const markup = html({ phoneCards: ["assistant"] });
    expect(markup).toMatch(/<div[^>]*data-phone-off="true"[^>]*><p data-card="health"/);
    expect(markup).not.toMatch(/data-phone-off="true"[^>]*><p data-card="assistant"/);
  });

  it("does the same in the person's own desktop arrangement", () => {
    const markup = html({ desktopOrder: ["priorities", "health", "assistant"], phoneCards: [] });
    expect(markup).toMatch(/<div class="[^"]*max-md:hidden[^"]*"[^>]*><p data-card="health"/);
    expect(markup).not.toMatch(/<div class="[^"]*max-md:hidden[^"]*"[^>]*><p data-card="header"/);
  });

  it("shows on phones a chosen card the desktop layout hides, only on phones", () => {
    const markup = html({ phoneOnly: [card("calendar", "charts")], phoneCards: ["calendar"] });
    expect(markup).toMatch(/<div class="[^"]*md:hidden[^"]*"[^>]*><p data-card="calendar"/);
  });
});
