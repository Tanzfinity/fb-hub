import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));

import { TONE_CLASS } from "./booking-tone";
import { DiaryKey } from "./diary-grid";

describe("DiaryKey", () => {
  it("explains every colour and pattern in words, drawn as in the diary", async () => {
    const html = renderToStaticMarkup(await DiaryKey());
    for (const words of [
      "Booked",
      "Confirmed",
      "Checked in",
      "Completed",
      "Cancelled or no-show",
      "Clash: red edge",
      "Blocked",
      "Closed",
      "Getting the room ready",
      "from the booking system (read-only)",
    ])
      expect(html).toContain(words);
    expect(html).toMatch(/bg-diary-booked[^>]*><\/span>Booked/);
    expect(html).toMatch(/bg-surface-muted[^>]*border-dashed[^>]*><\/span>Cancelled or no-show/);
  });

  it("never draws cancelled like booked grey", () => {
    expect(TONE_CLASS.cancelled).not.toContain("diary-booked");
    expect(TONE_CLASS.cancelled).toContain("border-dashed");
    expect(TONE_CLASS.booked).not.toContain("border-dashed");
  });
});
