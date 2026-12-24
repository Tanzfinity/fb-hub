import { Wrench } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { ClipboardCheck } from "lucide-react";
import { describe, expect, it } from "vitest";
import { ListRow, ListRows, RowChevron } from "./list-row";

describe("ListRow", () => {
  it("shows the whole title, wrapped, when it must be read in full", () => {
    const long = "Why is the walk-in fridge reading 9°C after the delivery this morning?";
    const html = renderToStaticMarkup(<ListRow icon={ClipboardCheck} title={long} fullTitle />);
    expect(html).toMatch(new RegExp(`class="[^"]*break-words[^"]*"[^>]*>${long}`));
    expect(html).not.toMatch(/class="[^"]*truncate[^"]*"[^>]*>Why is/);
  });

  it("wraps the meta line too when the title is shown in full", () => {
    const html = renderToStaticMarkup(
      <ListRow
        icon={ClipboardCheck}
        title="T"
        meta="06/12/2026 · Alex Taylor · Copilot"
        fullTitle
      />,
    );
    expect(html).not.toMatch(/class="[^"]*truncate[^"]*"[^>]*>06\/12/);
  });

  it("makes the whole row one link with title and meta", () => {
    const html = renderToStaticMarkup(
      <ListRow href="/a" icon={ClipboardCheck} title="Opening checks" meta="Done 07/12 08:40" />,
    );
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toMatch(/<a [^>]*href="\/a"[^>]*>[\s\S]*Opening checks[\s\S]*Done 07\/12 08:40/);
  });

  it("passes extra link settings to the row's link", () => {
    const html = renderToStaticMarkup(
      <ListRow href="/a" icon={ClipboardCheck} title="T" linkProps={{ target: "_blank" }} />,
    );
    expect(html).toMatch(/<a [^>]*target="_blank"[^>]*href="\/a"/);
  });

  it("is a plain row without a link or chevron when there is no href", () => {
    const html = renderToStaticMarkup(<ListRow icon={ClipboardCheck} title="T" />);
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("m9 18 6-6-6-6");
  });

  it("colours the icon and meta for danger", () => {
    const html = renderToStaticMarkup(
      <ListRow href="/a" icon={ClipboardCheck} tone="danger" title="T" meta="Overdue" />,
    );
    expect(html).toContain("bg-danger-tint");
    expect(html).toMatch(/class="[^"]*text-danger[^"]*"[^>]*>Overdue/);
  });

  it("uses the board tint pairs for the icon and a semibold title", () => {
    const warn = renderToStaticMarkup(<ListRow icon={ClipboardCheck} tone="warning" title="T" />);
    expect(warn).toContain("bg-warning-tint");
    const neutral = renderToStaticMarkup(
      <ListRow icon={ClipboardCheck} tone="neutral" title="T" />,
    );
    expect(neutral).toContain("bg-neutral-tint");
    expect(neutral).toContain("text-neutral-foreground");
    expect(neutral).toMatch(/class="[^"]*font-semibold[^"]*"[^>]*>T</);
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
        icon={ClipboardCheck}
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
    // The pill sits before the chevron.
    expect(html.indexOf("Critical")).toBeLessThan(html.lastIndexOf("<svg"));
  });

  it("shows no status pill without a status", () => {
    const html = renderToStaticMarkup(<ListRow icon={ClipboardCheck} tone="danger" title="T" />);
    expect(html).not.toContain('data-slot="row-status"');
  });

  it("renders trailing content before the chevron", () => {
    const html = renderToStaticMarkup(
      <ListRow href="/a" icon={ClipboardCheck} title="T" trailing={<span>Badge</span>} />,
    );
    expect(html.indexOf("Badge")).toBeLessThan(html.lastIndexOf("<svg"));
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
        <ListRow icon={Wrench} title="One" />
        <ListRow icon={Wrench} title="Two" />
      </ListRows>,
    );
    expect(html.match(/<li/g)).toHaveLength(2);
  });
});

describe("ListRow icon shape (FINAL boards)", () => {
  it("puts the icon in a rounded square, not a circle", () => {
    const html = renderToStaticMarkup(<ListRow icon={Wrench} title="T" />);
    expect(html).toMatch(/<span class="[^"]*size-9[^"]*rounded-\[10px\]/);
    expect(html).not.toMatch(/size-9[^"]*rounded-full/);
  });
});
