import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import messages from "@/messages/en-GB.json";

import type { AppCardData } from "./app-card";
import { Footer } from "./footer";
import { Header } from "./header";
import { Hero } from "./hero";

const m = messages.landing;
const legal: [string, string][] = [
  ["Privacy notice", "/legal/privacy-notice"],
  ["Terms of service", "/legal/terms-of-service"],
  ["All legal documents", "/legal"],
];

const header = renderToStaticMarkup(<Header copy={m.header} />);
const hero = renderToStaticMarkup(
  <Hero copy={m.hero} cards={[m.cards.opening, m.cards.waiting2] as AppCardData[]} />,
);
const footer = renderToStaticMarkup(
  <Footer copy={m.footer} header={m.header} legal={legal} year={2026} company={null} />,
);

function hrefFor(html: string, text: string): string[] {
  const out: string[] = [];
  for (const a of html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)) {
    if (a[2].replace(/<[^>]+>/g, "").trim() === text) out.push(a[1]);
  }
  return out;
}

describe("landing header and hero", () => {
  it("links the calls to action to the right places", () => {
    expect(hrefFor(header, m.header.request)).toContain("/request-access");
    expect(hrefFor(header, m.header.demo)).toContain("/demo?start=1");
    expect(hrefFor(header, m.header.signIn)).toContain("/sign-in");
    expect(hrefFor(header, m.header.integrations)).toContain("/integrations");
    expect(hrefFor(header, m.header.helpCentre)).toContain("/help");
    expect(hrefFor(hero, m.hero.request)).toEqual(["/request-access"]);
    expect(hrefFor(hero, m.hero.demo)).toEqual(["/demo?start=1"]);
  });

  it("points the Features menu at the page sections", () => {
    expect(hrefFor(header, m.header.featureLinks.features)).toContain("#features");
    expect(hrefFor(header, m.header.featureLinks.platform)).toContain("#platform");
    expect(hrefFor(header, m.header.featureLinks.ai)).toContain("#ai");
    expect(hrefFor(header, m.header.featureLinks.functions)).toContain("#functions");
  });

  it("points Who it's for at the five departments", () => {
    for (const [id, label] of Object.entries(m.header.whoLinks)) {
      expect(hrefFor(header, label)).toContain(`#${id}`);
    }
  });

  it("gives every menu button aria-expanded", () => {
    const buttons = [...header.matchAll(/<button[^>]*>/g)].map((b) => b[0]);
    expect(buttons.length).toBeGreaterThanOrEqual(3);
    for (const b of buttons) expect(b).toMatch(/aria-expanded="false"/);
  });

  it("has one h1 with the whole headline", () => {
    expect(hero.match(/<h1/g)).toHaveLength(1);
    const text = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(hero)![1].replace(/<[^>]+>/g, "");
    expect(text).toBe("Rotas, food safety and daily checks in one workspace");
  });
});

describe("landing footer", () => {
  it("renders every legal link", () => {
    for (const [label, href] of legal) expect(hrefFor(footer, label)).toEqual([href]);
  });

  it("renders the department and team links", () => {
    for (const l of [...m.footer.deptLinks, ...m.footer.teamLinks]) {
      expect(hrefFor(footer, l.label)).toContain(l.href);
    }
  });

  it("shows the year", () => {
    expect(footer).toContain("© 2026 Taventra Hub");
  });
});
