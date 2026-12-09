import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import messages from "@/messages/en-GB.json";

import { PropertiesTablet, TeamPhones, type PhonesText, type TabletText } from "./feature-screens";

const tabletText: TabletText = messages.marketing.tablet;
const phonesText: PhonesText = messages.marketing.phones;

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

  it("shows real screenshots with empty alt text", () => {
    expect(tablet).toContain("reports-tablet");
    expect(phones).toContain("temperatures-phone");
    expect(phones).toContain("report-issue-phone");
    for (const img of (tablet + phones).match(/<img[^>]*>/g) ?? []) expect(img).toContain('alt=""');
  });

  it("describes the figures the screenshots show", () => {
    expect(tabletText.description).toMatch(/71%/);
    expect(phonesText.temperaturesDescription).toMatch(/out of range/);
    expect(phonesText.reportDescription).toMatch(/food safety/i);
  });

  it("hides the device drawings from assistive technology", () => {
    expect(tablet).toMatch(/role="img"[^>]*><div[^>]*aria-hidden="true"/);
    expect(phones).toMatch(/role="img"[^>]*><div[^>]*aria-hidden="true"/);
  });

  it("never names Apple products", () => {
    expect(tablet + phones).not.toMatch(/iphone|ipad|apple|macbook|dynamic.?island/i);
  });
});
