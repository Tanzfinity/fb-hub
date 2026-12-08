import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiLabel } from "./ai-label";

describe("AiLabel", () => {
  it('renders "AI" as a small decorative chip', () => {
    const html = renderToStaticMarkup(<AiLabel label="AI" />);
    expect(html).toContain(">AI<");
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("rounded-full");
    expect(html).toContain("text-[11px]");
    expect(html).toContain("font-semibold");
    expect(html).toContain("bg-ai-chip");
    expect(html).toContain("text-accent-text");
  });
});
