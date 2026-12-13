import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { ComingUpList, type ComingUpRow } from "./coming-up-list";

const labels = {
  kicker: "Coming up today",
  title: "Your next steps",
  label: "Today's next timed items",
  checksDone: "Checks done",
  checksOf: "{done} of {total}",
  empty: "Nothing else timed for today.",
  done: "Done",
};

const row = (n: number, extra: Partial<ComingUpRow> = {}): ComingUpRow => ({
  key: `r${n}`,
  time: `1${n}:00`,
  title: `Item ${n}`,
  area: "people",
  areaLabel: "People",
  href: `/app/x/item/${n}`,
  done: false,
  ...extra,
});

function html(rows: ComingUpRow[], checks = { done: 0, total: 1 }) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      <ComingUpList rows={rows} checks={checks} seeMoreHref="/app/x/today" labels={labels} />
    </NextIntlClientProvider>,
  );
}

describe("ComingUpList (board APP1, glass panel)", () => {
  it("shows the first three timed items with gradient time pills and their area", () => {
    const markup = html([row(1), row(2), row(3), row(4), row(5)]);
    expect(markup).toContain("Item 1");
    expect(markup).toContain("Item 3");
    expect(markup).not.toContain("Item 4");
    expect(markup).toMatch(/<span[^>]*bg-\(image:--band\)[^>]*>11:00<\/span>/);
    expect(markup).toContain("People");
  });

  it("counts every item and links the rest to Today: 5 items, 3 shown → See more (2)", () => {
    const markup = html([row(1), row(2), row(3), row(4), row(5)]);
    expect(markup).toMatch(/data-glass-count[^>]*>5</);
    expect(markup).toContain("See more (2)");
    expect(markup).toMatch(/href="\/app\/x\/today"/);
  });

  it("shows checks done with a progress track", () => {
    const markup = html([row(1)], { done: 2, total: 5 });
    expect(markup).toContain("Checks done");
    expect(markup).toContain("2 of 5");
    expect(markup).toContain('role="progressbar"');
    expect(markup).toContain('aria-valuenow="2"');
  });

  it("leaves the checks line out when no checks are due today", () => {
    expect(html([row(1)], { done: 0, total: 0 })).not.toContain("Checks done");
  });

  it("marks a done check", () => {
    expect(html([row(1, { done: true })])).toContain('aria-label="Done"');
  });

  it("says so when nothing is timed", () => {
    const markup = html([]);
    expect(markup).toContain("Nothing else timed for today.");
    expect(markup).not.toContain("See more");
  });
});
