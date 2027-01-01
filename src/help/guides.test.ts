import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { getShot, helpGuides, helpSections } from "./guides";
import shots from "./shots.json";

type StepText = { title?: string; body?: string; alt?: string; tip?: string };
type GuideText = { title?: string; summary?: string; steps?: Record<string, StepText> };
const text = messages.help.guides as Record<string, GuideText>;
const sections = messages.help.sections as Record<string, { title?: string }>;

describe("Help Centre guides", () => {
  it("have unique slugs and known sections", () => {
    const slugs = helpGuides.map((g) => g.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const g of helpGuides) expect(helpSections).toContain(g.section);
    for (const s of helpSections) expect(sections[s]?.title).toBeTruthy();
  });

  it("only link to guides that exist", () => {
    const slugs = new Set(helpGuides.map((g) => g.slug));
    for (const g of helpGuides)
      for (const r of g.related) expect(slugs, `${g.slug} → ${r}`).toContain(r);
  });

  it("only send a step to another guide that exists", () => {
    const slugs = new Set(helpGuides.map((g) => g.slug));
    for (const g of helpGuides)
      for (const s of g.steps)
        if (s.guide) {
          expect(slugs, `${g.slug}.${s.key}`).toContain(s.guide);
          expect(s.guide, `${g.slug}.${s.key}`).not.toBe(g.slug);
        }
  });

  it("have no wording left over for a step or guide that is gone", () => {
    expect(Object.keys(text).sort()).toEqual(helpGuides.map((g) => g.slug).sort());
    for (const g of helpGuides)
      expect(Object.keys(text[g.slug]?.steps ?? {}).sort(), g.slug).toEqual(
        g.steps.map((s) => s.key).sort(),
      );
  });

  it("keep their earlier words for the search, under a guide that exists", () => {
    const slugs = helpGuides.map((g) => g.slug);
    expect(Object.keys(messages.help.words).filter((slug) => !slugs.includes(slug))).toEqual([]);
    for (const [old, slug] of [
      ["HR set-up", "set-up-hr"],
      ["log a temperature", "record-temperatures-cleaning-and-deliveries"],
      ["write handover", "tasks-and-handovers"],
      ["all reports", "read-your-reports"],
    ] as const)
      expect(messages.help.words[slug]).toContain(old);
  });

  it("have every picture on disk, and no picture that nothing shows", () => {
    const used = new Set(helpGuides.flatMap((g) => g.steps.map((s) => s.shot)));
    expect(Object.keys(shots).filter((id) => !used.has(id as keyof typeof shots))).toEqual([]);
    const files = readdirSync(path.join(process.cwd(), "public/help"));
    expect(files.sort()).toEqual(
      Object.values(shots)
        .map((shot) => path.basename(shot.src))
        .sort(),
    );
  });

  it("have a picture in every guide", () => {
    for (const g of helpGuides)
      expect(
        g.steps.some((s) => s.shot),
        g.slug,
      ).toBe(true);
  });

  // Bold words are what a person must find on the screen, so they must be on it: this fails
  // when a menu, tab or button is renamed and its guide is not.
  it("put only the app's own wording in bold", () => {
    const { help, ...product } = messages;
    const plain = (s: string) => s.replace(/’/g, "'").replace(/<[^>]+>/g, "");
    const words: string[] = [];
    const collect = (value: unknown) => {
      if (typeof value === "string") words.push(plain(value));
      else if (value && typeof value === "object") Object.values(value).forEach(collect);
    };
    collect(product);
    collect([help.panel, help.guide]);
    const seen = words.join("\n");
    // Not in the messages file: names of other companies' products and of permissions
    // (kept in the database), and the plus sign in front of Add shift.
    const known = new Set([
      "WordPress:",
      "Squarespace:",
      "Wix:",
      "Another website:",
      "Write function sheets",
      "See wage totals",
      "+ Add shift",
    ]);
    const missing: string[] = [];
    for (const g of helpGuides)
      for (const s of g.steps)
        for (const [, bold] of (text[g.slug]?.steps?.[s.key]?.body ?? "").matchAll(
          /<b>(.*?)<\/b>/g,
        ))
          if (!known.has(bold!) && !seen.includes(plain(bold!)))
            missing.push(`${g.slug}.${s.key}: ${bold}`);
    expect(missing).toEqual([]);
  });

  it("keep to the wording rules", () => {
    const all = JSON.stringify(text);
    for (const banned of [
      /localhost/i,
      // Only as the warning that it never says so.
      /(?<!never confirms that a dish is )safe for/i,
      /free from/i,
      /records are stored in London/i,
      /No card details needed/i,
      /carry across/i,
      /Plan the week/i,
      /\bLMS\b/,
    ])
      expect(all).not.toMatch(banned);
  });

  it("have wording for every step", () => {
    for (const g of helpGuides) {
      const t = text[g.slug];
      expect(t?.title, g.slug).toBeTruthy();
      expect(t?.summary, g.slug).toBeTruthy();
      for (const s of g.steps) {
        const step = t?.steps?.[s.key];
        expect(step?.title, `${g.slug}.${s.key}`).toBeTruthy();
        expect(step?.body, `${g.slug}.${s.key}`).toBeTruthy();
        if (s.shot) expect(step?.alt, `${g.slug}.${s.key} alt`).toBeTruthy();
      }
    }
  });

  it("refer only to markers drawn on their screenshot", () => {
    for (const g of helpGuides) {
      for (const s of g.steps) {
        const body = text[g.slug]?.steps?.[s.key]?.body ?? "";
        const used = [...body.matchAll(/<m>(\d+)<\/m>/g)].map((m) => Number(m[1]));
        if (!s.shot) {
          // A step without its own screenshot may only point back at the guide's first one.
          const first = g.steps.find((x) => x.shot)?.shot;
          const n = first ? getShot(first).markers.length : 0;
          for (const u of used) expect(u, `${g.slug}.${s.key}`).toBeLessThanOrEqual(n);
          continue;
        }
        expect(Object.keys(shots), `${g.slug}.${s.key}`).toContain(s.shot);
        const markers = getShot(s.shot).markers.map((m) => m.n);
        for (const u of used) expect(markers, `${g.slug}.${s.key} marker ${u}`).toContain(u);
        for (const n of markers)
          expect(used, `${g.slug}.${s.key} marker ${n} unexplained`).toContain(n);
      }
    }
  });
});
