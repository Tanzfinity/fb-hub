import { Fragment } from "react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

export type FigureCell = {
  value: React.ReactNode;
  tone?: "good" | "bad" | "quiet";
  /** On a phone the first figure has no column name over it: what it counts, when the value doesn't say. */
  unit?: string;
};
export type FigureRow = {
  key: string;
  name: string;
  /** What the row is made of. */
  href?: string;
  /** Under the name, quiet: a formula or a reason. */
  note?: React.ReactNode;
  /** One for each column after the name. */
  cells: FigureCell[];
  /** "soft": a sum on the way to the result. */
  strong?: boolean | "soft";
  /** Starts a group: its name stands above this row. */
  group?: string;
};

const TONE = {
  good: "text-success font-semibold",
  bad: "text-(--danger-text) font-semibold",
  quiet: "text-muted-foreground",
} as const;
const HEAD = "bg-table-head px-3 py-2 text-right text-sm font-semibold first:pl-5 last:pr-5";

/**
 * Figures in columns. On a phone a row is a short list: the name with the first figure beside it, and the others under it with
 * the name of their column. It stays a table for a screen reader.
 */
export function FigureTable({
  label,
  columns,
  rows,
  more = false,
  level = false,
}: {
  /** What the table shows, for a screen reader. */
  label: string;
  /** The first is the name's. */
  columns: string[];
  rows: FigureRow[];
  /** The columns count the same: the first figure is no more than the others. */
  level?: boolean;
  /** Something stands under the table in the same box. */
  more?: boolean;
}) {
  return (
    <div className={cn("overflow-hidden", !more && "rounded-b-(--radius-box)")}>
      <table role="table" aria-label={label} className="w-full border-collapse max-md:block">
        <thead role="rowgroup" className="max-md:sr-only">
          <tr role="row">
            {columns.map((c, i) => (
              <th
                key={c}
                role="columnheader"
                scope="col"
                className={cn(HEAD, i === 0 && "text-left")}
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-md:block">
          {rows.map((r) => (
            <Fragment key={r.key}>
              {r.group ? (
                <tr role="row" className="max-md:block">
                  <th
                    role="rowheader"
                    scope="rowgroup"
                    colSpan={columns.length}
                    className="bg-box-cream border-border border-t px-5 py-2.5 text-left font-bold max-md:block"
                  >
                    {r.group}
                  </th>
                </tr>
              ) : null}
              <tr
                role="row"
                data-figure={r.key}
                className={cn(
                  "max-md:border-border md:[&>*]:border-border max-md:flex max-md:flex-wrap max-md:gap-x-3 max-md:gap-y-0.5 max-md:border-t max-md:px-5 max-md:py-2.5 md:[&>*]:border-t",
                  r.strong && (r.strong === "soft" ? "bg-surface-muted" : "bg-box-mauve"),
                )}
              >
                <th
                  role="rowheader"
                  scope="row"
                  className={cn(
                    "px-5 py-2.5 text-left align-top max-md:min-w-0 max-md:flex-[1_1_50%] max-md:p-0",
                    r.strong ? "font-bold" : r.note ? "font-semibold" : "font-normal",
                  )}
                >
                  {r.href ? (
                    <Link
                      href={r.href}
                      className="text-accent-text relative font-semibold break-words before:absolute before:-inset-x-2 before:-inset-y-2.5 hover:underline"
                    >
                      {r.name}
                    </Link>
                  ) : (
                    <span className="break-words">{r.name}</span>
                  )}
                  {r.note ? (
                    <span className="text-muted-foreground block text-sm font-normal">
                      {r.note}
                    </span>
                  ) : null}
                </th>
                {r.cells.map((c, i) => (
                  <td
                    key={columns[i + 1]}
                    role="cell"
                    className={cn(
                      "px-3 py-2.5 text-right align-top tabular-nums last:pr-5 max-md:p-0 max-md:last:pr-0",
                      i > 0 && "max-md:basis-full max-md:text-left max-md:text-sm",
                      (i === 0 || r.strong) && "font-semibold",
                      level && !r.strong && "md:font-normal",
                      // An amount or a short word stays in one piece.
                      typeof c.value === "string" && c.value.length <= 16 && "whitespace-nowrap",
                      c.tone && TONE[c.tone],
                      // Nothing to say in this column: on a phone its name would stand alone.
                      c.value === "" && "max-md:hidden",
                    )}
                  >
                    {i > 0 ? (
                      <span className="text-foreground font-normal md:hidden">
                        {columns[i + 1]}:{" "}
                      </span>
                    ) : null}
                    {c.value}
                    {c.unit ? <span className="font-normal md:hidden"> {c.unit}</span> : null}
                  </td>
                ))}
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
