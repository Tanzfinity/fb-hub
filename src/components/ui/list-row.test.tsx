import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListRow, ListRows, RowChevron } from "./list-row";

describe("ListRow", () => {
  it("shows the whole title, wrapped, when it must be read in full", () => {
    const long = "Why is the walk-in fridge reading 9°C after the delivery this morning?";
    const html = renderToStaticMarkup(<ListRow title={long} fullTitle />);
    expect(html).toMatch(new RegExp(`class="[^"]*break-words[^"]*"[^>]*>${long}`));
    expect(html).not.toMatch(/class="[^"]*truncate[^"]*"[^>]*>Why is/);
  });

  it("wraps the meta line too when the title is shown in full", () => {
    const html = renderToStaticMarkup(
      <ListRow title="T" meta="06/12/2026 · Alex Taylor · Copilot" fullTitle />,
    );
    expect(html).not.toMatch(/class="[^"]*truncate[^"]*"[^>]*>06\/12/);
  });

  it("makes the whole row one link with title and meta", () => {
    const html = renderToStaticMarkup(
      <ListRow href="/a" title="Opening checks" meta="Done 07/12 08:40" />,
    );
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toMatch(/<a [^>]*href="\/a"[^>]*>[\s\S]*Opening checks[\s\S]*Done 07\/12 08:40/);
  });

  it("passes extra link settings to the row's link", () => {
    const html = renderToStaticMarkup(
      <ListRow href="/a" title="T" linkProps={{ target: "_blank" }} />,
    );
    expect(html).toMatch(/<a [^>]*target="_blank"[^>]*href="\/a"/);
  });

  it("is a plain row without a link or chevron when there is no href", () => {
    const html = renderToStaticMarkup(<ListRow title="T" />);
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("m9 18 6-6-6-6");
  });

  it("colours the quiet line for danger and has no symbols (owner, 24/12/2026)", () => {
    const html = renderToStaticMarkup(<ListRow href="/a" tone="danger" title="T" meta="Overdue" />);
    expect(html).toMatch(/class="[^"]*text-danger[^"]*"[^>]*>Overdue/);
    expect(html).toMatch(/class="[^"]*font-semibold[^"]*"[^>]*>T</);
    expect(html).not.toContain("<svg");
  });

  it("a list with a title is the picture's box: tinted strip, h2 and count", () => {
    const html = renderToStaticMarkup(
      <ListRows title="Prep list" count="2 of 5" tone="mauve" id="prep">
        <ListRow title="Chicken stock" />
      </ListRows>,
    );
    expect(html).toMatch(/<section[^>]*id="prep"/);
    expect(html).toContain("bg-box-mauve");
    expect(html).toMatch(/<h2[^>]*>Prep list<\/h2>/);
    expect(html).toContain("2 of 5");
    expect(html).toMatch(/<ul[^>]*aria-label="Prep list"/);
  });

  it("frames a list like a card: 20px corners", () => {
    const html = renderToStaticMarkup(
      <ListRows>
        <li>a</li>
      </ListRows>,
    );
    expect(html).toContain("rounded-(--radius-box)");
  });

  it("shows a status word as a visible pill, so tone is not the only signal", () => {
    const html = renderToStaticMarkup(
      <ListRow
        href="/a"
        tone="danger"
        title="Close the walk-in fridge door"
        meta="Overdue · 3 h late · Alex Taylor"
        status={{ label: "Critical", tone: "critical" }}
      />,
    );
    // The status word is a visible pill (never screen-reader only, never cut off).
    expect(html).toMatch(/<span[^>]*data-slot="row-status"[^>]*>Critical<\/span>/);
    const pill = html.match(/<span[^>]*data-slot="row-status"[^>]*>/)![0];
    expect(pill).toContain("bg-danger-tint");
    expect(pill).toContain("whitespace-nowrap");
    expect(pill).not.toContain("sr-only");
    // The meta line keeps its danger colour. Putting "Overdue" first is up to the page
    // (overdueLabel in src/core/late-by.ts); ListRow shows the meta as given.
    expect(html).toMatch(/class="[^"]*text-danger[^"]*"[^>]*>Overdue · 3 h late/);
  });

  it("shows no status pill without a status", () => {
    const html = renderToStaticMarkup(<ListRow tone="danger" title="T" />);
    expect(html).not.toContain('data-slot="row-status"');
  });
});

describe("RowChevron", () => {
  it("is decorative", () => {
    expect(renderToStaticMarkup(<RowChevron />)).toMatch(/<svg[^>]*aria-hidden="true"/);
  });
});

describe("ListRows", () => {
  it("is a list with dividers", () => {
    const html = renderToStaticMarkup(
      <ListRows label="Due today">
        <li>a</li>
      </ListRows>,
    );
    expect(html).toMatch(/<ul[^>]*aria-label="Due today"/);
    expect(html).toContain("divide-y");
  });

  it("wraps each row in a list item", () => {
    const html = renderToStaticMarkup(
      <ListRows>
        <ListRow title="One" />
        <ListRow title="Two" />
      </ListRows>,
    );
    expect(html.match(/<li/g)).toHaveLength(2);
  });
});
