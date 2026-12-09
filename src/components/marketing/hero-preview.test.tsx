import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import messages from "@/messages/en-GB.json";

import { HeroPreview, type PreviewText } from "./hero-preview";

const sampleText: PreviewText = messages.marketing.preview;

describe("HeroPreview", () => {
  const html = renderToStaticMarkup(<HeroPreview t={sampleText} />);

  it("is one image to assistive technology with the full description", () => {
    expect(html).toMatch(/role="img"[^>]*aria-label="[^"]*15 arrivals[^"]*"/);
    expect((html.match(/role="img"/g) ?? []).length).toBe(1);
  });

  it("says the screenshots use fictional sample data", () => {
    expect(sampleText.description).toMatch(/fictional sample data/);
  });

  it("shows two real screenshots with empty alt text inside the described image", () => {
    const imgs = html.match(/<img[^>]*>/g) ?? [];
    expect(imgs).toHaveLength(2);
    for (const img of imgs) expect(img).toContain('alt=""');
    expect(html).toContain("overview-desktop");
    expect(html).toContain("overview-phone");
  });

  it("hides the laptop and the phone inside the image from assistive technology", () => {
    expect(html).toMatch(/role="img"[^>]*><div[^>]*aria-hidden="true"/);
    expect(html).toMatch(/heroPhoneSlot[^>]*aria-hidden="true"/);
  });

  it("never names Apple products", () => {
    expect(html).not.toMatch(/iphone|macbook|apple|dynamic.?island/i);
  });
});
