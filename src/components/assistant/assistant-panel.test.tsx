import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssistantPanel } from "./assistant-panel";

const panel = (
  <AssistantPanel
    title="Manager Assistant"
    practiceLabel="Practice mode"
    questionLabel="Ask about your records"
    askLabel="Ask"
    askHref="/app/oak/assistant"
  >
    <p>2 fridge checks are overdue</p>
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

describe("AssistantPanel shape", () => {
  it("has the 20px card radius of the navy boards at every width", () => {
    const html = renderToStaticMarkup(panel);
    expect(html).toContain("rounded-(--radius-box)");
    expect(html).not.toContain("sm:rounded-lg");
  });
});
