import { createRequire } from "node:module";
import { join } from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import messages from "@/messages/en-GB.json";

import { PHONE_SHOTS, PhoneBand } from "./phone-band";

// sharp comes with Next.js (it is not a direct dependency).
const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve("next"))("sharp") as (file: string) => {
  metadata: () => Promise<{ width?: number; height?: number }>;
};

const html = renderToStaticMarkup(<PhoneBand copy={messages.landing.phone} />);

describe("phone band", () => {
  it("has the owner's heading, which also names the section and the phone list", () => {
    expect(html).toMatch(/<h2 id="phone-title"[^>]*>Made for busy shifts<\/h2>/);
    expect(html.match(/aria-labelledby="phone-title"/g)).toHaveLength(2);
    expect(html).toContain(
      "Staff open Taventra in the browser. There is no app store and no hardware to buy.",
    );
  });

  it("shows three captioned phones, each with its own screen and a description", () => {
    const captions = [...html.matchAll(/<p[^>]*>([^<]+)<\/p><div/g)].map((m) => m[1]);
    expect(captions).toEqual([
      "Record a fridge temperature",
      "Mark a room ready",
      "Check what is coming up",
    ]);
    const images = html.match(/<img[^>]*>/g) ?? [];
    expect(images).toHaveLength(3);
    ["phone-temperatures", "phone-housekeeping", "phone-events"].forEach((name, i) => {
      expect(images[i]).toContain(name);
      expect(images[i]).toMatch(/alt="[^"]{20,}"/);
    });
  });

  it("can be reached by keyboard, because the phones scroll sideways on narrow screens", () => {
    expect(html).toMatch(/<ul[^>]*tabindex="0"/i);
  });

  it("reserves each image's real size, so nothing moves while they load", async () => {
    for (const s of PHONE_SHOTS) {
      const meta = await sharp(join(process.cwd(), "public", s.src)).metadata();
      expect([meta.width, meta.height], s.src).toEqual([s.width, s.height]);
    }
  });
});
