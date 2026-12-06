import { renderToStaticMarkup } from "react-dom/server";
import { Bell } from "lucide-react";
import { describe, expect, it } from "vitest";
import {
  ItemCell,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./data-table";

describe("table parts", () => {
  const html = renderToStaticMarkup(
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="text-right">Hours</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell className="text-right">
            <ItemCell icon={Bell} title="Alex" subtitle="Chef" />
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>,
  );

  it("uses separated borders", () => {
    expect(html).toContain("border-separate");
    expect(html).toContain("border-spacing-0");
  });

  it("renders a column header", () => {
    expect(html).toMatch(/<th[^>]*scope="col"/);
    expect(html).toContain("bg-table-head");
  });

  it("keeps className", () => {
    expect(html.match(/<th[^>]*class="[^"]*text-right/)).toBeTruthy();
    expect(html.match(/<td[^>]*class="[^"]*text-right/)).toBeTruthy();
  });

  it("renders item cell text", () => {
    expect(html).toContain("Alex");
    expect(html).toContain("Chef");
  });
});
