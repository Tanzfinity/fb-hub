import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { MAX_QUESTION, type Answer } from "../constants";

vi.mock("server-only", () => ({}));
const { AskPanel, AnswerCard } = await import("./ask-panel");

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  );

const ask = vi.fn(async () => ({}));
const panel = (props: Partial<Parameters<typeof AskPanel>[0]> = {}) =>
  wrap(
    <AskPanel
      orgSlug="oak"
      kind="copilot"
      ask={ask}
      examples={["What is overdue today?"]}
      banner={<p>BANNER</p>}
      {...props}
    />,
  );

describe("AskPanel", () => {
  it("is the assistant surface: gradient border, spark mark, named heading and the mode note", () => {
    const html = panel();
    expect(html).toMatch(/<section[^>]*aria-labelledby="[^"]+"[^>]*class="[^"]*var\(--ai-border\)/);
    expect(html).toContain("bg-hero");
    expect(html).toMatch(/<h2[^>]*>Manager Assistant<\/h2>/);
    expect(html).toContain("<p>BANNER</p>");
  });

  it("fills the question box from a link, cut to the maximum length", () => {
    expect(panel({ initialQuestion: "Who is on shift?" })).toMatch(
      /<textarea[^>]*>Who is on shift\?<\/textarea>/,
    );
    const long = "a".repeat(MAX_QUESTION + 20);
    const html = panel({ initialQuestion: long });
    expect(html).toContain(`>${"a".repeat(MAX_QUESTION)}</textarea>`);
    expect(html).not.toContain("a".repeat(MAX_QUESTION + 1));
  });

  it("leaves the box empty without a question and asks nothing by itself", () => {
    expect(panel()).toMatch(/<textarea[^>]*><\/textarea>/);
    expect(ask).not.toHaveBeenCalled();
  });

  it("offers example questions as tint pills that fill the box", () => {
    const pill = panel().match(/<button[^>]*>What is overdue today\?<\/button>/)?.[0] ?? "";
    expect(pill).toContain('type="button"');
    expect(pill).toContain("rounded-full");
    expect(pill).toContain("bg-tint");
  });
});

describe("AnswerCard", () => {
  const answer = (overrides: Partial<Answer> = {}): Answer =>
    ({
      kind: "sop",
      outcome: "answered",
      mode: "practice",
      paragraphs: ["Use the blue board."],
      sections: [],
      sources: [{ kind: "sop", title: "Chopping boards", href: "/app/oak/sops/1" }],
      suggestions: [],
      automation: "none",
      ...overrides,
    }) as Answer;

  it("says a safety answer in words, not only with colour", () => {
    const html = wrap(
      <AnswerCard
        asked={{ question: "Is the soup nut free?", answer: answer({ outcome: "safety" }), at: 1 }}
        orgSlug="oak"
      />,
    );
    expect(html).toContain("Allergy questions are not answered here");
  });

  it("shows each source as a pill link", () => {
    const html = wrap(
      <AnswerCard asked={{ question: "Boards?", answer: answer(), at: 1 }} orgSlug="oak" />,
    );
    const link = html.match(/<a[^>]*href="\/app\/oak\/sops\/1"[^>]*>/)?.[0] ?? "";
    expect(link).toContain("rounded-full");
  });
});
