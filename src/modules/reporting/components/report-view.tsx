import { useTranslations } from "next-intl";
import { TintBox, type BoxTone } from "@/components/ui/tint-box";
import { TableScroll } from "@/components/ui/table-scroll";
import { displayCell, isProblem, labelOf, type ReportFile } from "@/lib/report-file/model";
import { cn } from "@/lib/utils";

const TONES: BoxTone[] = ["mauve", "cream", "peach"];
type Section = ReportFile["sections"][number];

/** At most two columns and ten rows. */
const small = (s?: Section) => !!s && s.columns.length <= 2 && s.rows.length <= 10;
/** A short table with another short one beside it. */
const isShort = (s: Section, next?: Section, before?: Section) =>
  small(s) && (small(next) || small(before));

const right = (k?: string) => k === "number" || k === "pence" || k === "percent";

/** A table of a report, or of some of its columns (their places in `section.columns`). */
function SectionTable({ section: s, columns }: { section: Section; columns: number[] }) {
  return (
    <table className="w-full border-collapse text-[15px] print:text-[9pt]">
      <thead>
        <tr>
          {columns.map((j) => {
            const c = s.columns[j];
            return (
              <th
                key={c.label}
                scope="col"
                className={cn(
                  "bg-table-head px-3 py-2 font-semibold whitespace-nowrap first:pl-5 last:pr-5 print:px-1.5",
                  right(c.kind) ? "text-right" : "text-left",
                )}
              >
                {c.label}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {s.rows.map((row, i) => (
          <tr key={i} className="border-border border-t">
            {columns.map((j) => (
              <td
                key={j}
                className={cn(
                  "px-3 py-2 align-top first:pl-5 last:pr-5 print:px-1.5",
                  right(s.columns[j].kind) ? "text-right tabular-nums" : "text-left",
                  typeof row[j] === "number" && "whitespace-nowrap",
                  isProblem(s, i, j) && "font-semibold text-(--danger-text)",
                )}
              >
                {displayCell(row[j] ?? null, s.columns[j].kind)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {s.total ? (
        <tfoot>
          <tr className="border-foreground border-t-2 font-bold">
            {columns.map((j) => (
              <td
                key={j}
                className={cn(
                  "px-3 py-2 first:pl-5 last:pr-5 print:px-1.5",
                  right(s.columns[j].kind) ? "text-right tabular-nums" : "text-left",
                  typeof s.total![j] === "number" && "whitespace-nowrap",
                  isProblem(s, "total", j) && "text-(--danger-text)",
                )}
              >
                {displayCell(s.total![j] ?? null, s.columns[j].kind)}
              </td>
            ))}
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
}

/** More columns than this do not fit across A4, even when the browser prints smaller. */
const PAPER_MAX = 12;
/** How many go into each part, after the first column, which every part repeats. */
const PAPER_PART = 7;

/** On paper only: a very wide table in parts below each other, each with the first column. */
function PaperParts({ section: s }: { section: Section }) {
  const t = useTranslations("common");
  const rest = s.columns.map((_, i) => i).slice(1);
  const parts = Array.from({ length: Math.ceil(rest.length / PAPER_PART) }, (_, n) =>
    rest.slice(n * PAPER_PART, (n + 1) * PAPER_PART),
  );
  return (
    <div className="border-border hidden flex-col gap-5 border-t pt-3 print:flex">
      {parts.map((columns, n) => (
        <div key={n} className="flex flex-col gap-1">
          <p className="break-after-avoid px-5 font-semibold">
            {t("tablePart", {
              part: n + 1,
              parts: parts.length,
              first: s.columns[columns[0]].label,
              last: s.columns[columns[columns.length - 1]].label,
            })}
          </p>
          <SectionTable section={s} columns={[0, ...columns]} />
        </div>
      ))}
    </div>
  );
}

/** A tinted box, or a plain one when the table has no name. */
function SectionBox({
  title,
  tone,
  className,
  children,
}: {
  title?: string;
  tone: BoxTone;
  className?: string;
  children: React.ReactNode;
}) {
  return title ? (
    <TintBox heading="h2" title={title} tone={tone} className={className}>
      {children}
    </TintBox>
  ) : (
    <section
      data-raised="plain"
      className={cn(
        "border-border bg-surface overflow-hidden rounded-(--radius-box) border",
        className,
      )}
    >
      {children}
    </section>
  );
}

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
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <dl className="flex flex-wrap gap-x-6 gap-y-1">
          {r.meta.map(([k, v]) => (
            <div key={k} className="flex min-w-0 flex-wrap gap-x-1.5">
              <dt className="text-muted-foreground">{k}:</dt>
              <dd className="font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
        {r.about ? (
          <div className="flex flex-col">
            <h2 className="font-bold">{labelOf(r, "about")}</h2>
            <p>{r.about}</p>
          </div>
        ) : null}
        {r.figures?.length ? (
          <ul aria-label={labelOf(r, "figures")} className="flex flex-wrap gap-x-6 gap-y-1">
            {r.figures.map((f) => (
              <li key={f.label}>
                <span className={cn("font-bold tabular-nums", f.problem && "text-(--danger-text)")}>
                  {f.value}
                </span>{" "}
                {f.label}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {r.findings?.length ? (
        <TintBox heading="h2" title={labelOf(r, "findings")} tone="peach">
          <ul className="divide-border border-border divide-y border-t">
            {r.findings.map((f) => (
              <li
                key={f.text}
                className={cn("px-5 py-2.5", f.problem && "font-semibold text-(--danger-text)")}
              >
                {f.problem ? <span className="sr-only">{problemWord}: </span> : null}
                {f.text}
              </li>
            ))}
          </ul>
        </TintBox>
      ) : null}

      {/* Short two-column tables sit side by side; wider ones take the whole line. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        {r.sections.map((s, si) => (
          <SectionBox
            key={si}
            title={s.heading}
            tone={TONES[si % TONES.length]}
            className={cn(!isShort(s, r.sections[si + 1], r.sections[si - 1]) && "lg:col-span-2")}
          >
            {s.rows.length === 0 && s.empty ? (
              <p className="border-border text-muted-foreground border-t px-5 py-3">{s.empty}</p>
            ) : (
              <>
                <TableScroll
                  label={s.heading}
                  className={cn(
                    "border-border border-t",
                    s.columns.length > PAPER_MAX && "print:hidden",
                  )}
                >
                  <SectionTable section={s} columns={s.columns.map((_, i) => i)} />
                </TableScroll>
                {s.columns.length > PAPER_MAX ? <PaperParts section={s} /> : null}
              </>
            )}
          </SectionBox>
        ))}
      </div>

      {r.glossary?.length ? (
        <TintBox heading="h2" title={labelOf(r, "glossary")} tone="cream">
          <dl className="border-border grid gap-x-6 gap-y-2 border-t px-5 py-4 sm:grid-cols-[minmax(10rem,auto)_1fr]">
            {r.glossary.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="font-semibold">{k}</dt>
                <dd className="text-muted-foreground">{v}</dd>
              </div>
            ))}
          </dl>
        </TintBox>
      ) : null}
      {r.footnote ? <p className="text-muted-foreground text-sm">{r.footnote}</p> : null}
    </div>
  );
}
