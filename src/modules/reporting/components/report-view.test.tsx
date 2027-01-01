import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import type { ReportFile } from "@/lib/report-file/model";
import { ReportView } from "./report-view";

const report = (columns: number): ReportFile =>
  ({
    title: "Test",
    meta: [],
    sections: [
      {
        heading: "Wide",
        columns: Array.from({ length: columns }, (_, i) => ({ label: `Col${i + 1}` })),
        rows: [Array.from({ length: columns }, (_, i) => `cell${i + 1}`)],
      },
    ],
  }) as unknown as ReportFile;
const html = (columns: number) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      <ReportView report={report(columns)} problemWord="Problem" />
    </NextIntlClientProvider>,
  );

describe("a report on paper", () => {
  it("prints a table that fits as it is on screen, never clipped", () => {
    const out = html(12);
    expect(out.match(/<table/g)).toHaveLength(1);
    expect(out).toContain("print:overflow-visible");
    expect(out).not.toContain("print:hidden");
  });

  it("prints a wider table in parts that each repeat the first column, with every column once", () => {
    const out = html(19);
    const paper = out.slice(out.indexOf("print:flex"));
    expect(paper.match(/<table/g)).toHaveLength(3);
    expect(paper.match(/>Col1<\/th>/g)).toHaveLength(3);
    for (let i = 2; i <= 19; i++) {
      expect(paper.match(new RegExp(`>Col${i}</th>`, "g")), `Col${i}`).toHaveLength(1);
      expect(paper.match(new RegExp(`>cell${i}</td>`, "g")), `cell${i}`).toHaveLength(1);
    }
    expect(paper).toContain("Part 1 of 3: Col2 to Col8");
    expect(paper).toContain("Part 3 of 3: Col16 to Col19");
    // The one table of the screen stays off the paper.
    expect(out.slice(0, out.indexOf("<table"))).toContain("print:hidden");
  });
});
