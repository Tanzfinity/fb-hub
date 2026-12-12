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
  TableRowHead,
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
    // FINAL boards: dark header words on the pale blue head row.
    expect(html).toMatch(/<th[^>]*scope="col"[^>]*class="[^"]*text-foreground/);
  });

  it("keeps className", () => {
    expect(html.match(/<th[^>]*class="[^"]*text-right/)).toBeTruthy();
    expect(html.match(/<td[^>]*class="[^"]*text-right/)).toBeTruthy();
  });

  it("renders item cell text", () => {
    expect(html).toContain("Alex");
    expect(html).toContain("Chef");
  });

  it("renders a row header without the header background", () => {
    const row = renderToStaticMarkup(
      <table>
        <tbody>
          <TableRow>
            <TableRowHead>Alex</TableRowHead>
          </TableRow>
        </tbody>
      </table>,
    );
    expect(row).toContain('<th scope="row"');
    expect(row).not.toContain("bg-table-head");
  });

  it("removes the last row border from cells and row headers", () => {
    expect(html).toContain("[&amp;:last-child&gt;:is(td,th)]:border-b-0");
  });

  it("lets a className override the default header padding", () => {
    const head = renderToStaticMarkup(
      <table>
        <thead>
          <tr>
            <TableHead className="p-2">Name</TableHead>
          </tr>
        </thead>
      </table>,
    );
    expect(head).toContain("p-2");
    expect(head).not.toContain("px-3");
    expect(head).not.toContain("py-[11px]");
  });
});

describe("table look", () => {
  it("gives the header band 12px bold labels and rows 15px text", () => {
    const head = renderToStaticMarkup(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );
    expect(head).toContain("text-xs");
    expect(head).toContain("font-bold");
    expect(head).toContain("sm:text-[15px]");
  });

  it("tints a row outside a limit", () => {
    const row = renderToStaticMarkup(
      <table>
        <tbody>
          <TableRow tone="danger">
            <TableCell>9.1°C</TableCell>
          </TableRow>
        </tbody>
      </table>,
    );
    expect(row).toContain("bg-danger-tint");
  });
});
