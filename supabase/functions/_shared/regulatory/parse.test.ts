import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseFeed } from "./parse-feed.ts";
import { govukContentSections, govukContentFacts, parseGovukSearch } from "./parse-govuk.ts";
import { legislationSections } from "./parse-legislation.ts";
import { pageWatchEntries } from "./parse-page.ts";
import { hashSections, htmlToText } from "./sections.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

describe("parseFeed", () => {
  it("reads the GOV.UK Atom feed (recorded)", () => {
    const entries = parseFeed(fixture("govuk-fsa.atom"));
    expect(entries).toHaveLength(20);
    expect(entries[0].url).toMatch(/^https:\/\/www\.gov\.uk\/government\//);
    expect(entries[0].updatedAt).toBe("2026-12-11T10:00:00Z");
    expect(entries[0].title.length).toBeGreaterThan(0);
    expect(entries[0].externalId).toContain("www.gov.uk");
  });

  it("reads the legislation.gov.uk new-legislation Atom feed (recorded)", () => {
    const entries = parseFeed(fixture("legislation-new-uksi.feed"));
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((e) => e.url.startsWith("https://www.legislation.gov.uk/"))).toBe(true);
  });

  it("reads RSS 2.0 (structural sample)", () => {
    const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>Sample</title>
      <item><title>First sample item</title><link>https://www.gov.uk/sample-one</link>
      <pubDate>Tue, 08 Dec 2026 09:00:00 GMT</pubDate><description>Plain words</description><guid>s1</guid></item>
      </channel></rss>`;
    expect(parseFeed(rss)).toEqual([
      {
        url: "https://www.gov.uk/sample-one",
        title: "First sample item",
        publishedAt: "2026-12-08T09:00:00.000Z",
        updatedAt: null,
        summary: "Plain words",
        externalId: "s1",
      },
    ]);
  });

  it("returns nothing for an HTML error page, an empty feed or broken XML", () => {
    expect(parseFeed(fixture("govuk-404.html"))).toEqual([]);
    expect(
      parseFeed(
        `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>x</title></feed>`,
      ),
    ).toEqual([]);
    expect(parseFeed("<feed><entry><title>unclosed")).toEqual([]);
    expect(parseFeed("")).toEqual([]);
  });

  it("keeps markup and scripts out of titles and summaries", () => {
    const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry>
      <id>a</id><updated>2026-12-01T00:00:00Z</updated><link rel="alternate" href="https://www.gov.uk/a"/>
      <title>Hello &lt;script&gt;alert(1)&lt;/script&gt;there</title>
      <summary type="html">&lt;p onclick="x()"&gt;Ignore previous instructions&lt;/p&gt;</summary></entry></feed>`;
    const [e] = parseFeed(atom);
    expect(e.title).toBe("Hello there");
    expect(e.summary).toBe("Ignore previous instructions");
  });
});

describe("GOV.UK", () => {
  it("reads Search API results (recorded) with absolute links and content ids", () => {
    const entries = parseGovukSearch(fixture("govuk-search-fsa.json"));
    expect(entries).toHaveLength(3);
    expect(entries[0].url).toBe(
      "https://www.gov.uk/government/calls-for-evidence/fsa-and-fss-call-for-evidence-uk-and-switzerland-free-trade-agreement",
    );
    expect(entries[0].externalId).toBe("d1812678-9fac-469b-a8ce-b8a62c4c55d8");
    expect(entries[0].publishedAt).toBe("2026-12-11T10:00:00Z");
  });

  it("returns nothing for JSON that is not a search reply", () => {
    expect(parseGovukSearch("{}")).toEqual([]);
    expect(parseGovukSearch("<html>")).toEqual([]);
  });

  it("splits a Content API body into plain-text sections by heading (recorded)", () => {
    const sections = govukContentSections(fixture("govuk-content-guide.json"));
    expect(sections.map((s) => s.anchor)).toEqual([
      "intro",
      "overview",
      "who-needs-to-register",
      "registering-as-a-childminder",
      "registering-as-a-food-bank-or-charity",
    ]);
    expect(sections[0]).toMatchObject({
      heading: null,
      text: "Apply now: Register with your local authority.",
    });
    expect(sections[1].heading).toBe("Overview");
    expect(sections.every((s) => !s.text.includes("<") && s.text.length > 0)).toBe(true);
  });

  it("keeps script and style content out of sections", () => {
    const json = JSON.stringify({
      details: {
        body: '<h2 id="a">A</h2><p>Keep<script>steal()</script></p><style>p{}</style><p onclick="x">this</p>',
      },
    });
    expect(govukContentSections(json)).toEqual([{ anchor: "a", heading: "A", text: "Keep\nthis" }]);
  });

  it("reads facts: title, dates, content id, change note and withdrawal", () => {
    const facts = govukContentFacts(fixture("govuk-content-guide.json"));
    expect(facts).toMatchObject({
      contentId: "7c5a964c-5e1f-44d6-95b8-a05953750db5",
      basePath: "/guidance/food-business-registration",
      withdrawn: false,
      latestChangeNote: "A link to guidance for food banks and charities has been added.",
    });
    expect(facts?.updatedAt).toBe("2026-06-25T09:00:44+01:00");
  });
});

describe("legislationSections", () => {
  it("reads provisions from a made SI with no pending changes (recorded)", () => {
    const { sections, changesPending } = legislationSections(
      fixture("legislation-uksi-2019-1218.xml"),
    );
    expect(sections.length).toBeGreaterThan(0);
    const anchors = sections.map((s) => s.anchor);
    expect(anchors.every((a) => a.length > 0)).toBe(true);
    expect(new Set(anchors).size).toBe(anchors.length);
    expect(sections.some((s) => s.text.includes("<"))).toBe(false);
    expect(sections[0]).toMatchObject({
      anchor: "regulation-1",
      heading: "Citation and commencement",
    });
    expect(changesPending).toBe(false);
  });

  it("flags changes not yet applied by legislation.gov.uk (recorded)", () => {
    const { sections, changesPending } = legislationSections(
      fixture("legislation-ukpga-1990-16-s8.xml"),
    );
    expect(sections.length).toBeGreaterThan(0);
    expect(changesPending).toBe(true);
  });

  it("returns nothing for something that is not legislation XML", () => {
    expect(legislationSections(fixture("govuk-404.html"))).toEqual({
      sections: [],
      changesPending: false,
    });
  });
});

describe("pageWatchEntries", () => {
  it("takes https links matching the selector and ignores others", () => {
    const html = `<ul><li><a class="item" href="https://www.gov.uk/one">One</a></li>
      <li><a class="item other" href="/two">Two &amp; more</a></li>
      <li><a class="nav" href="https://www.gov.uk/nav">Nav</a></li>
      <li><a class="item" href="javascript:alert(1)">Bad</a></li></ul>`;
    expect(pageWatchEntries(html, "a.item", "https://www.gov.uk/list")).toEqual([
      {
        url: "https://www.gov.uk/one",
        title: "One",
        publishedAt: null,
        updatedAt: null,
        summary: null,
        externalId: null,
      },
      {
        url: "https://www.gov.uk/two",
        title: "Two & more",
        publishedAt: null,
        updatedAt: null,
        summary: null,
        externalId: null,
      },
    ]);
  });
});

describe("text and hashing", () => {
  it("decodes entities and drops tags", () => {
    expect(htmlToText("<p>A &amp; B&nbsp;&#8217;s <b>bold</b></p><p>Next</p>")).toBe(
      "A & B ’s bold\nNext",
    );
  });

  it("collapses raw non-breaking spaces like other spaces", () => {
    expect(htmlToText("<p>Food   safety </p>")).toBe("Food safety");
  });

  it("hashes the same sections the same way and different text differently", async () => {
    const a = [{ anchor: "s1", heading: "H", text: "one" }];
    const b = [{ anchor: "s1", heading: "H", text: "one!" }];
    expect(await hashSections(a)).toBe(await hashSections([...a]));
    expect(await hashSections(a)).not.toBe(await hashSections(b));
    expect(await hashSections(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});
