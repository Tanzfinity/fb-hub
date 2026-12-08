import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HeroCard } from "./hero-card";

const html = (props: Partial<Parameters<typeof HeroCard>[0]> = {}) =>
  renderToStaticMarkup(
    <HeroCard
      title="Needs you now"
      value={25}
      pill={{ label: "urgent", tone: "ink" }}
      note="49 open in the Action Centre"
      href="/app/x/actions"
      linkLabel="Open the Action Centre"
      {...props}
    />,
  );

describe("HeroCard", () => {
  it("is a turquoise card with dark ink, never white text", () => {
    const markup = html();
    expect(markup).toMatch(/class="[^"]*bg-hero[^"]*text-hero-foreground/);
    expect(markup).not.toContain("text-white");
  });

  it("gives the figure, title, pill and note as text", () => {
    const markup = html();
    expect(markup).toContain(">Needs you now<");
    expect(markup).toContain(">25<");
    expect(markup).toContain(">urgent<");
    expect(markup).toContain("49 open in the Action Centre");
  });

  it("titles the card as a heading, so screen readers can jump to it", () => {
    expect(html()).toMatch(/<h2[^>]*>Needs you now<\/h2>/);
  });

  it("has a named arrow link to its page", () => {
    const link = html().match(/<a [^>]*>/)?.[0] ?? "";
    expect(link).toContain('href="/app/x/actions"');
    expect(link).toContain('aria-label="Open the Action Centre"');
    expect(link).toContain("size-11");
  });

  it("has the 20px card radius of the navy boards", () => {
    expect(html()).toContain("rounded-[20px]");
    expect(html()).not.toContain("rounded-[22px]");
  });

  it("cuts the top-right corner with a mask so any background shows through", () => {
    expect(html()).toContain("hero-notch");
  });

  it("marks overdue pills in solid red with the word kept", () => {
    const markup = html({ pill: { label: "3 overdue", tone: "danger" } });
    expect(markup).toMatch(/<span [^>]*class="[^"]*bg-danger-solid[^"]*"[^>]*>3 overdue<\/span>/);
  });

  it("keeps the card at zero and says so", () => {
    const markup = html({ value: 0, pill: undefined, zeroNote: "Nothing needs you right now" });
    expect(markup).toContain(">0<");
    expect(markup).toContain("Nothing needs you right now");
  });

  it("shows the period as a pill", () => {
    expect(html({ period: "Today" })).toMatch(/<span [^>]*rounded-full[^>]*>Today<\/span>/);
  });
});
