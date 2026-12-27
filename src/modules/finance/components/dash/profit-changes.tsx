import { bar3d } from "@/components/charts/bar3d";
import { cn } from "@/lib/utils";

export type ChangeRow = {
  key: string;
  name: string;
  /** What it adds to the profit; null when that is not known. */
  pence: number | null;
  words: string;
};

/** Each group as a bar to the right (more profit) or the left (less) of one line. It is a table, so nothing is only a colour. */
export function ProfitChanges({
  label,
  columns,
  rows,
}: {
  label: string;
  columns: [string, string];
  rows: ChangeRow[];
}) {
  const most = Math.max(1, ...rows.map((r) => Math.abs(r.pence ?? 0)));
  const width = (n: number) => `${Math.max(n === 0 ? 0 : 1.5, (Math.abs(n) / most) * 100)}%`;
  return (
    <table role="table" aria-label={label} className="block w-full px-5 py-4">
      <thead role="rowgroup" className="sr-only">
        <tr role="row">
          {columns.map((c) => (
            <th key={c} role="columnheader" scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block">
        {rows.map((r) => (
          <tr
            key={r.key}
            role="row"
            data-change={r.key}
            className="grid grid-cols-[6.25rem_minmax(0,1fr)_4.75rem] items-center gap-x-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,4fr)_6rem]"
          >
            <th role="rowheader" scope="row" className="py-2 text-left font-medium break-words">
              {r.name}
            </th>
            <td aria-hidden className="grid grid-cols-2 self-stretch">
              {[-1, 1].map((side) => (
                <span
                  key={side}
                  className={cn(
                    "flex items-center",
                    side < 0 ? "border-input justify-end border-r" : "border-input -ml-px border-l",
                  )}
                >
                  {r.pence !== null && Math.sign(r.pence) === side ? (
                    <span
                      data-bar3d={bar3d(r.pence, "row")}
                      className={cn(
                        "relative h-5",
                        side > 0 ? "bg-success rounded-r-[4px]" : "bg-danger-solid rounded-l-[4px]",
                      )}
                      style={{ width: width(r.pence) }}
                    />
                  ) : null}
                </span>
              ))}
            </td>
            <td
              role="cell"
              className={cn(
                "text-right tabular-nums",
                r.pence === null ? "text-muted-foreground text-sm" : "font-semibold",
              )}
            >
              {r.words}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
