import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import messages from "@/messages/en-GB.json";

import { ClosingCta, FactsCards, GettingStarted, SiteHeader, StartSmallPanel } from "./sections";

const m = messages.marketing;

const header = renderToStaticMarkup(
  <SiteHeader
    t={{
      label: m.nav.label,
      product: m.nav.product,
      modules: m.nav.modules,
      integrations: m.nav.integrations,
      gettingStarted: m.nav.gettingStarted,
      signIn: m.nav.signIn,
      demo: m.nav.demo,
    }}
  />,
);
const facts = renderToStaticMarkup(
  <FactsCards
    label={m.facts.label}
    items={[
      { key: "devices", title: m.facts.devicesTitle, body: m.facts.devicesBody },
      { key: "offline", title: m.facts.offlineTitle, body: m.facts.offlineBody },
      { key: "private", title: m.facts.privateTitle, body: m.facts.privateBody },
    ]}
  />,
);
const startSmall = renderToStaticMarkup(
  <StartSmallPanel
    title={m.startSmall.title}
    body={m.startSmall.body}
    switches={Object.values(m.startSmall.switches)}
  />,
);
const steps = renderToStaticMarkup(
  <GettingStarted
    eyebrow={m.access.eyebrow}
    title={m.access.title}
    steps={Object.values(m.access.steps)}
  />,
);
const cta = renderToStaticMarkup(
  <ClosingCta
    title={m.cta.title}
    body={m.cta.body}
    demo={m.hero.demoLive}
    request={m.hero.request}
  />,
);

describe("landing sections", () => {
  it("FactsCards renders three items with their titles and bodies", () => {
    expect((facts.match(/<li/g) ?? []).length).toBe(3);
    for (const text of [
      m.facts.devicesTitle,
      m.facts.devicesBody,
      m.facts.offlineTitle,
      m.facts.offlineBody,
      m.facts.privateTitle,
      m.facts.privateBody,
    ]) {
      expect(facts).toContain(text.replace(/'/g, "&#x27;"));
    }
  });

  it("SiteHeader links to the page sections, integrations, sign in and the demo", () => {
    for (const href of [
      "#product",
      "#modules",
      "/integrations",
      "#getting-started",
      "/sign-in",
      "/demo?start=1",
    ]) {
      expect(header).toContain(`href="${href}"`);
    }
    expect(header).toContain(`aria-label="${m.nav.label}"`);
  });

  it("StartSmallPanel keeps its decorative switches inside an aria-hidden element", () => {
    const hidden = startSmall.match(/<div[^>]*aria-hidden="true"[^>]*>([\s\S]*)<\/div>/);
    expect(hidden).not.toBeNull();
    for (const label of Object.values(m.startSmall.switches)) {
      expect(hidden?.[1]).toContain(label);
    }
    expect(startSmall).toContain(m.startSmall.title);
  });

  it("GettingStarted shows the three numbered steps", () => {
    expect((steps.match(/<li/g) ?? []).length).toBe(3);
    expect(steps).toContain("<ol");
    expect(steps).toContain('id="getting-started"');
  });

  it("ClosingCta links to the demo and to request access", () => {
    expect(cta).toContain('href="/demo?start=1"');
    expect(cta).toContain('href="/request-access"');
  });

  it("contains no customer quote or testimonial", () => {
    for (const html of [header, facts, startSmall, steps, cta]) {
      expect(html).not.toMatch(/customer quote/i);
      expect(html).not.toContain("<blockquote");
    }
  });
});
