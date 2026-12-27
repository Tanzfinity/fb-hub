import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));

import { TONE_BLOCK, TONE_CLASS, ToneBadge } from "./booking-tone";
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
    // The same solid blocks as in the diary, small.
    const swatch = (word: string) =>
      new RegExp(`class="([^"]*)"[^>]*></span>${word}`).exec(html)![1];
    for (const [word, tone] of [
      ["Booked", "booked"],
      ["Confirmed", "confirmed"],
      ["Checked in", "checked_in"],
      ["Completed", "completed"],
    ] as const)
      for (const cls of [...TONE_BLOCK[tone].split(" "), "block-3d-small"])
        expect(swatch(word).split(" "), word).toContain(cls);
    for (const cls of ["block-3d-inset", "block-3d-clash", "block-3d-small", "border-danger"])
      expect(swatch("Clash: red edge").split(" ")).toContain(cls);
    for (const word of ["Cancelled or no-show", "Blocked", "Closed", "Getting the room ready"])
      expect(swatch(word), word).not.toContain("block-3d");
    expect(html).toMatch(/bg-surface-muted[^>]*border-dashed[^>]*><\/span>Cancelled or no-show/);
  });

  it("keeps the page's own words on the lists, which show no colour behind them", () => {
    const badge = renderToStaticMarkup(<ToneBadge tone="booked" label="Booked" />);
    expect(badge).toContain("text-foreground");
    expect(badge).not.toContain("diary-booked-ink");
  });

  it("never draws cancelled like booked", () => {
    expect(TONE_CLASS.cancelled).not.toContain("diary-booked");
    expect(TONE_CLASS.cancelled).toContain("border-dashed");
    expect(TONE_CLASS.booked).not.toContain("border-dashed");
  });
});
