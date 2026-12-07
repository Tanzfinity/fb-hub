import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";

/** The figures behind a chart as a real table, folded away under "Show as a table". */
export function ChartTable({
  toggle,
  caption,
  columns,
  rows,
}: {
  toggle: string;
  caption: string;
  columns: string[];
  /** One row per point: the first cell names the row. */
  rows: string[][];
}) {
  return (
    <details className="mt-2">
      <summary className="text-accent-text cursor-pointer text-xs font-semibold">{toggle}</summary>
      <div className="mt-2 overflow-x-auto">
        <Table className="text-xs">
          <caption className="sr-only">{caption}</caption>
          <TableHeader>
            <tr>
              {columns.map((c, i) => (
                <TableHead key={c} className={i > 0 ? "text-right" : undefined}>
                  {c}
                </TableHead>
              ))}
            </tr>
          </TableHeader>
          <TableBody>
            {rows.map(([head, ...cells]) => (
              <TableRow key={head}>
                <TableRowHead className="py-2">{head}</TableRowHead>
                {cells.map((c, i) => (
                  <TableCell key={i} className="py-2 text-right tabular-nums">
                    {c}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </details>
  );
}
