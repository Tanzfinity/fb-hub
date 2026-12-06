import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import messages from "@/messages/en-GB.json";

import { HeroPreview, type PreviewText } from "./hero-preview";

const sampleText: PreviewText = messages.marketing.preview;

function leaves(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(leaves);
  return [];
}

describe("HeroPreview", () => {
  it("is one image to assistive technology with the full description", () => {
    const html = renderToStaticMarkup(<HeroPreview t={sampleText} />);
    expect(html).toMatch(/role="img"[^>]*aria-label="[^"]*23 arrivals[^"]*"/);
    expect((html.match(/role="img"/g) ?? []).length).toBe(1);
  });

  it("writes the final counter values into the markup for no-JS and reduced motion", () => {
    const html = renderToStaticMarkup(<HeroPreview t={sampleText} />);
    for (const n of ["23", "140", "37", "86"]) expect(html).toContain(`--to:${n}`);
  });

  it("hides the laptop and the phone inside the image from assistive technology", () => {
    const html = renderToStaticMarkup(<HeroPreview t={sampleText} />);
    expect(html).toMatch(/role="img"[^>]*><div[^>]*aria-hidden="true"/);
    expect(html).toMatch(
      /<div[^>]*heroPhone[^>]*aria-hidden="true"|<div[^>]*aria-hidden="true"[^>]*heroPhone/,
    );
  });

  it("shows every translated string and no hard-coded day before Monday", () => {
    const html = renderToStaticMarkup(<HeroPreview t={sampleText} />);
    const { description, ...visible } = sampleText;
    expect(description).toMatch(/86%/);
    for (const text of leaves(visible)) expect(html).toContain(text);
    expect(html).not.toMatch(/>Sun</);
  });

  it("never names Apple products", () => {
    const html = renderToStaticMarkup(<HeroPreview t={sampleText} />);
    expect(html).not.toMatch(/iphone|macbook|apple|dynamic.?island/i);
  });
});
