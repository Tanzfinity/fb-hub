import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { ListRow, ListRows } from "./list-row";
import { ShowMoreRows } from "./show-more";

const draw = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      {node}
    </NextIntlClientProvider>,
  );
const rows = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("long lists", () => {
  it("a list over 25 rows shows 25 and 'Show more (N)'; print still holds every row", () => {
    const html = draw(
      <ListRows label="Checks">
        {rows(40).map((i) => (
          <ListRow key={i} title={`Row ${i}`} />
        ))}
      </ListRows>,
    );
    expect(html).toContain("Show more (15)");
    expect(html.match(/Row \d+/g)).toHaveLength(40);
    expect(html.match(/<li class="hidden print:list-item"/g)).toHaveLength(15);
  });

  it("a list of 25 rows has no button", () => {
    const html = draw(
      <ListRows label="Checks">
        {rows(25).map((i) => (
          <ListRow key={i} title={`Row ${i}`} />
        ))}
      </ListRows>,
    );
    expect(html).not.toContain("Show more");
    expect(html).not.toContain("print:list-item");
  });

  it("does the same for table rows", () => {
    const html = draw(
      <table>
        <ShowMoreRows as="tbody" columns={2}>
          {rows(30).map((i) => (
            <tr key={i} className="x">
              <td>Row {i}</td>
            </tr>
          ))}
        </ShowMoreRows>
      </table>,
    );
    expect(html.match(/<tr class="x hidden print:table-row"/g)).toHaveLength(5);
    expect(html).toContain('colSpan="2"');
  });
});
