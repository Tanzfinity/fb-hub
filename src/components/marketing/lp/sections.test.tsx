import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import messages from "@/messages/en-GB.json";

import { Ai } from "./ai";
import { ChecksBand } from "./checks-band";
import { DEPARTMENTS, DepartmentRow } from "./department-row";
import { Functions } from "./functions";
import { MarketingSection } from "./marketing";
import { Platform } from "./platform";
import { TalkBand } from "./talk-band";
import { VenueBand } from "./venue-band";

const m = messages.landing;
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

const rows = DEPARTMENTS.map((d, i) =>
  renderToStaticMarkup(<DepartmentRow dept={d} reverse={i % 2 === 1} copy={m} />),
);
const platform = renderToStaticMarkup(<Platform copy={m} />);
const ai = renderToStaticMarkup(<Ai copy={m.ai} />);
const all = [
  ...rows,
  platform,
  ai,
  renderToStaticMarkup(<MarketingSection copy={m} />),
  renderToStaticMarkup(<VenueBand copy={m} />),
  renderToStaticMarkup(<ChecksBand copy={m.checks} />),
  renderToStaticMarkup(<TalkBand copy={m.talk} form={<p>form</p>} />),
].join("");

describe("department rows", () => {
  it("render the five department ids the header menu links to", () => {
    expect(DEPARTMENTS.map((d) => d.id)).toEqual(Object.keys(m.header.whoLinks));
    rows.forEach((html, i) => expect(html).toContain(`id="${DEPARTMENTS[i].id}"`));
  });

  it("link to request access and the demo", () => {
    for (const html of rows) {
      expect(html).toContain('href="/request-access"');
      expect(html).toContain('href="/demo?start=1"');
    }
  });
});

describe("platform", () => {
  it("lists 15 modules with honest status words", () => {
    expect(platform.match(/data-module=/g)).toHaveLength(15);
    const t = text(platform);
    expect(t).toMatch(/Manager Assistant .*Early access/);
    expect(t).toMatch(/Spa and leisure .*Available now/);
    for (const name of ["Marketing and guest feedback", "Finance and commercial"]) {
      expect(t).toMatch(new RegExp(`${name} .*On our roadmap`));
    }
  });

  it("has the More modules card with 11 pills", () => {
    expect(platform).toContain(m.more.title);
    expect(platform.match(/data-pill/g)).toHaveLength(11);
  });
});

describe("functions", () => {
  const html = renderToStaticMarkup(<Functions copy={m.functions} />);

  it("groups every function under the app's areas, with a jump link to each", () => {
    expect(html).toContain('id="functions"');
    for (const area of m.functions.areas) {
      expect(html).toContain(`id="${area.id}"`);
      expect(html).toContain(`href="#${area.id}"`);
    }
    const count = m.functions.areas.reduce((n, a) => n + a.items.length, 0);
    expect(html.match(/data-function/g)).toHaveLength(count);
  });

  it("labels early access and coming-soon items", () => {
    const t = text(html);
    expect(t).toMatch(/Manager Assistant Early access/);
    expect(t).toMatch(/Spa bookings, vouchers and waitlist Coming soon/);
  });
});

describe("AI section", () => {
  it("says Early access, shows three steps, the in-charge line and six cards", () => {
    const t = text(ai);
    expect(t).toContain("Early access");
    for (const s of m.ai.steps) expect(t).toContain(s.title);
    expect(t).toContain(m.ai.inCharge);
    expect(ai.match(/data-ai-card/g)).toHaveLength(6);
    expect(ai).toContain('id="ai"');
  });
});

describe("photos", () => {
  it('are decorative (alt="")', () => {
    const imgs = [...all.matchAll(/<img [^>]*>/g)].map((x) => x[0]);
    expect(imgs.length).toBeGreaterThanOrEqual(7);
    for (const img of imgs) expect(img).toMatch(/alt=""/);
  });

  it("carry no inline style", () => {
    for (const img of all.matchAll(/<img [^>]*>/g)) expect(img[0]).not.toMatch(/style=/);
  });

  it("have no shadow or glow in any landing stylesheet", () => {
    const dir = __dirname;
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".css"))) {
      const css = readFileSync(join(dir, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const rule of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
        if (!/\.(photo|disc)\b/.test(rule[1])) continue;
        expect(rule[2], `${file}: ${rule[1].trim()}`).not.toMatch(/box-shadow|filter/);
      }
    }
  });
});

describe("checks band", () => {
  it("keeps the compliance line and links to the help centre", () => {
    const html = renderToStaticMarkup(<ChecksBand copy={m.checks} />);
    expect(text(html)).toContain(m.checks.disclaimer);
    expect(html).toContain('href="/help"');
  });
});
