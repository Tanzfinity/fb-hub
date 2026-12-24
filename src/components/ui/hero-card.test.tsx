import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HeroCard, HeroRow } from "./hero-card";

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
  it("is a white card with a dark figure, not a blue band (Option A, owner 12/12/2026)", () => {
    const markup = html();
    expect(markup).toMatch(/data-hero-card="true" class="[^"]*bg-surface[^"]*text-foreground/);
    expect(markup).toContain("border-(--card-edge)");
    expect(markup).not.toContain("bg-hero");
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

  it("has a white button link to its page, named by its visible words", () => {
    const markup = html();
    const link = markup.match(/<a [^>]*>/)?.[0] ?? "";
    expect(link).toContain('href="/app/x/actions"');
    expect(link).toContain("glass-button");
    expect(link).toContain("min-h-11");
    expect(markup).toMatch(/<a [^>]*>Open the Action Centre<svg/);
  });

  it("is one band across a wide space and stacks when narrow (container query)", () => {
    const markup = html();
    expect(markup).toMatch(/class="[^"]*@container/);
    expect(markup).toMatch(/data-hero-card[^>]*class="[^"]*flex-col[^"]*@3xl:flex-row/);
    expect(markup).not.toContain("max-w-xl");
  });

  it("has the 20px card radius of the navy boards", () => {
    expect(html()).toContain("rounded-(--radius-box)");
    expect(html()).not.toContain("rounded-[22px]");
  });

  it("no longer cuts a notch (the link is a button inside the band)", () => {
    expect(html()).not.toContain("hero-notch");
  });

  it("marks overdue pills in soft red with the word kept", () => {
    const markup = html({ pill: { label: "3 overdue", tone: "danger" } });
    expect(markup).toMatch(
      /<span [^>]*class="[^"]*bg-danger-tint text-danger[^"]*"[^>]*>3 overdue<\/span>/,
    );
    expect(markup).not.toContain("bg-danger-solid");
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

describe("HeroRow", () => {
  it("puts several cards side by side from md, one column on phones", () => {
    const markup = renderToStaticMarkup(
      <HeroRow>
        <span>a</span>
        <span>b</span>
      </HeroRow>,
    );
    expect(markup).toMatch(
      /class="[^"]*grid[^"]*md:grid-cols-\[repeat\(auto-fit,minmax\(18rem,1fr\)\)\]/,
    );
  });
});
