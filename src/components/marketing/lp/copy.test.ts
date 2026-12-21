import { describe, expect, it } from "vitest";

import messages from "@/messages/en-GB.json";

const landing = messages.landing;
const all = JSON.stringify(landing).toLowerCase();

describe("landing page copy", () => {
  it("never uses the phrases the owner ruled out", () => {
    for (const phrase of [
      "your records are stored in london",
      "no card details needed",
      "carry across",
      "plan the week",
    ]) {
      expect(all, phrase).not.toContain(phrase);
    }
  });

  it("has no testimonials, ratings or customer counts", () => {
    for (const word of ["rated", "stars", "trusted by", "testimonial", "customers love"]) {
      expect(all, word).not.toContain(word);
    }
  });

  it("labels early access and roadmap items honestly", () => {
    const items = landing.platform.groups.flatMap((g) => g.items);
    const status = (name: string) => items.find((i) => i.name === name)?.status;
    expect(status("Manager Assistant")).toBe("early");
    expect(status("Marketing and guest feedback")).toBe("road");
    expect(status("Finance and commercial")).toBe("road");
    // Spa & Wellness v0 is live (roadmap, 16/12/2026); spa bookings are "Coming soon" below.
    expect(status("Spa and leisure")).toBe("live");
    expect(landing.ai.chip).toBe("Early access");
    expect(landing.marketing.chip).toBe("On our roadmap");
  });

  it("keeps the line that the product does not guarantee compliance", () => {
    expect(landing.checks.disclaimer).toContain("does not guarantee compliance");
  });

  it("lists the 11 further modules", () => {
    expect(landing.more.items).toEqual([
      "Daily checklists",
      "Shift handovers",
      "Tasks and issues",
      "Staff briefings",
      "Audits",
      "Stock counts",
      "Allergens",
      "HACCP and suppliers",
      "Staff documents",
      "Clock-in tablet",
      "Hotel system link",
    ]);
  });

  it("explains the functions without claims the owner ruled out", () => {
    const fn = JSON.stringify(landing.functions).toLowerCase();
    for (const word of [
      "copilot",
      "free from",
      "certify",
      "certified",
      " safe ",
      " safe.",
      "guarantee",
    ]) {
      expect(fn, word).not.toContain(word);
    }
    const items = landing.functions.areas.flatMap((a) => a.items) as {
      name: string;
      status?: string;
    }[];
    expect(items.find((i) => i.name === "Manager Assistant")?.status).toBe("early");
    expect(items.find((i) => i.name.startsWith("Spa bookings"))?.status).toBe("soon");
  });

  it("has no note under the slideshow", () => {
    expect(landing.slides).not.toHaveProperty("note");
  });
});
