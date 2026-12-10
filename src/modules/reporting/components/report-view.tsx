import { Card } from "@/components/ui/card";
import { TableScroll } from "@/components/ui/table-scroll";
import { displayCell, isProblem, labelOf, type ReportFile } from "@/lib/report-file/model";
import { cn } from "@/lib/utils";

/**
 * A report on screen, from the same object the downloads are made from: header, what it
 * shows, key findings, figures, tables and how to read it. Problems are red text (owner,
 * 10/12/2026), and each row also names the problem in words, so colour is never the only cue.
 */
export function ReportView({
  report: r,
  problemWord,
}: {
  report: ReportFile;
  problemWord: string;
}) {
  const right = (k?: string) => k === "number" || k === "pence" || k === "percent";
  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4">
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-x-6 gap-y-3 text-sm">
          {r.meta.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-muted-foreground text-[13px]">{k}</dt>
              <dd className="font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {r.about || r.findings?.length ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {r.about ? (
            <Card className="p-4">
              <h2 className="mb-2 text-base font-bold">{labelOf(r, "about")}</h2>
              <p className="text-[15px]">{r.about}</p>
            </Card>
          ) : null}
          {r.findings?.length ? (
            <Card className="p-4">
              <h2 className="mb-2 text-base font-bold">{labelOf(r, "findings")}</h2>
              <ul className="list-disc space-y-1 pl-5 text-[15px]">
                {r.findings.map((f) => (
                  <li key={f.text} className={cn(f.problem && "text-danger font-semibold")}>
                    {f.problem ? <span className="sr-only">{problemWord}: </span> : null}
                    {f.text}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      ) : null}

      {r.figures?.length ? (
        <ul
          aria-label={labelOf(r, "figures")}
          className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3"
        >
          {r.figures.map((f) => (
            <li key={f.label}>
              <Card className="h-full p-4">
                <p
                  className={cn(
                    "text-2xl font-bold tracking-tight tabular-nums",
                    f.problem && "text-danger",
                  )}
                >
                  {f.value}
                </p>
                <p className="text-muted-foreground text-[13px]">{f.label}</p>
              </Card>
            </li>
          ))}
        </ul>
      ) : null}

      {r.sections.map((s, si) => (
        <Card key={si} className="p-4">
          {s.heading ? <h2 className="mb-3 text-base font-bold">{s.heading}</h2> : null}
          {s.rows.length === 0 && s.empty ? (
            <p className="text-muted-foreground">{s.empty}</p>
          ) : (
            <TableScroll label={s.heading}>
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    {s.columns.map((c) => (
                      <th
                        key={c.label}
                        scope="col"
                        className={cn(
                          "bg-table-head px-3 py-2 font-semibold whitespace-nowrap",
                          right(c.kind) ? "text-right" : "text-left",
                        )}
                      >
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {s.rows.map((row, i) => (
                    <tr key={i} className="border-border border-t">
                      {s.columns.map((c, j) => (
                        <td
                          key={j}
                          className={cn(
                            "px-3 py-2 align-top",
                            right(c.kind) ? "text-right tabular-nums" : "text-left",
                            isProblem(s, i, j) && "text-danger font-semibold",
                          )}
                        >
                          {displayCell(row[j] ?? null, c.kind)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                {s.total ? (
                  <tfoot>
                    <tr className="border-foreground border-t-2 font-bold">
                      {s.columns.map((c, j) => (
                        <td
                          key={j}
                          className={cn(
                            "px-3 py-2",
                            right(c.kind) ? "text-right tabular-nums" : "text-left",
                            isProblem(s, "total", j) && "text-danger",
                          )}
                        >
                          {displayCell(s.total![j] ?? null, c.kind)}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </TableScroll>
          )}
        </Card>
      ))}

      {r.glossary?.length ? (
        <Card className="p-4">
          <h2 className="mb-2 text-base font-bold">{labelOf(r, "glossary")}</h2>
          <dl className="grid gap-x-6 gap-y-2 text-[15px] sm:grid-cols-[minmax(10rem,auto)_1fr]">
            {r.glossary.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="font-semibold">{k}</dt>
                <dd className="text-muted-foreground">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      ) : null}
      {r.footnote ? <p className="text-muted-foreground text-sm">{r.footnote}</p> : null}
    </div>
  );
}
