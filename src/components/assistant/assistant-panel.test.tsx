import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssistantPanel } from "./assistant-panel";
import { InsightLine } from "./insight-line";

const panel = (
  <AssistantPanel
    title="Manager Assistant"
    practiceLabel="Practice mode"
    questionLabel="Ask about your records"
    askLabel="Ask"
    askHref="/app/oak/assistant"
  >
    <InsightLine
      href="/app/oak/food-safety"
      text="2 fridge checks are overdue"
      source="Food safety"
    />
  </AssistantPanel>
);

describe("AssistantPanel", () => {
  it("is a named region with the practice label", () => {
    const html = renderToStaticMarkup(panel);
    expect(html).toMatch(/<section[^>]*aria-labelledby="[^"]+"/);
    expect(html).toContain("Manager Assistant");
    expect(html).toContain("Practice mode");
  });

  it("sends the question to the assistant page as q, by GET", () => {
    const html = renderToStaticMarkup(panel);
    expect(html).toMatch(/<form[^>]*action="\/app\/oak\/assistant"/);
    expect(html).not.toMatch(/<form[^>]*method="post"/i);
    expect(html).toMatch(/<input[^>]*name="q"/);
    expect(html).toMatch(/<label[^>]*>Ask about your records<\/label>/);
  });

  it("has the gradient border and the decorative spark", () => {
    const html = renderToStaticMarkup(panel);
    expect(html).toContain("var(--ai-border)");
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
  });
});

describe("InsightLine", () => {
  it("links the recorded fact to its source page and names the source", () => {
    const html = renderToStaticMarkup(
      <ul>
        <InsightLine
          href="/app/oak/food-safety"
          text="2 fridge checks are overdue"
          source="Food safety"
        />
      </ul>,
    );
    expect(html).toMatch(/<li><a [^>]*href="\/app\/oak\/food-safety"/);
    expect(html).toContain("2 fridge checks are overdue");
    expect(html).toContain("Food safety");
  });
});

describe("AssistantPanel shape", () => {
  it("has the 20px card radius of the navy boards at every width", () => {
    const html = renderToStaticMarkup(panel);
    expect(html).toContain("rounded-(--radius-box)");
    expect(html).not.toContain("sm:rounded-lg");
  });
});
