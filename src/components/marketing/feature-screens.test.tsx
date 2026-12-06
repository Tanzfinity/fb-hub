import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import messages from "@/messages/en-GB.json";

import { PropertiesTablet, TeamPhones, type PhonesText, type TabletText } from "./feature-screens";

const tabletText: TabletText = messages.marketing.tablet;
const phonesText: PhonesText = messages.marketing.phones;

function leaves(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(leaves);
  return [];
}

describe("feature screens", () => {
  const tablet = renderToStaticMarkup(<PropertiesTablet t={tabletText} />);
  const phones = renderToStaticMarkup(<TeamPhones t={phonesText} />);

  it("exposes three images in total, each with a non-empty label", () => {
    const labels = [...(tablet + phones).matchAll(/role="img"[^>]*aria-label="([^"]*)"/g)];
    expect(labels.length).toBe(3);
    expect((tablet.match(/role="img"/g) ?? []).length).toBe(1);
    expect((phones.match(/role="img"/g) ?? []).length).toBe(2);
    for (const [, label] of labels) expect(label.trim().length).toBeGreaterThan(10);
  });

  it("shows the sample figures", () => {
    expect(tablet).toContain("£610 of £720");
    expect(tablet).toContain("Needs attention");
    expect(tablet).toContain("On track");
    expect(phones).toContain("66°C");
    expect(phones).toContain("Within limits");
    expect(phones).toContain("Send to duty manager");
  });

  it("shows every translated string except the descriptions", () => {
    const { description, ...tabletVisible } = tabletText;
    expect(description).toMatch(/Oakmere House/);
    for (const text of leaves(tabletVisible)) expect(tablet).toContain(text);
    const { temperaturesDescription, reportDescription, ...phonesVisible } = phonesText;
    expect(temperaturesDescription).toMatch(/66°C/);
    expect(reportDescription).toMatch(/food safety/i);
    for (const text of leaves(phonesVisible)) expect(phones).toContain(text);
  });

  it("hides the device drawings from assistive technology", () => {
    expect((tablet.match(/aria-hidden="true"/g) ?? []).length).toBeGreaterThan(0);
    expect(tablet).toMatch(/role="img"[^>]*><div[^>]*aria-hidden="true"/);
    expect(phones).toMatch(/role="img"[^>]*><div[^>]*aria-hidden="true"/);
  });

  it("never names Apple products", () => {
    expect(tablet + phones).not.toMatch(/iphone|ipad|apple|macbook|dynamic.?island/i);
  });
});
