import Link from "@/components/ui/link";
import { formatDate } from "@/core/time";
import { formatPence } from "@/core/money";
import { cn } from "@/lib/utils";
import type { CashMove, CashWeek } from "../cash-flow";
import { moveHref, moveMeta, moveName, sureWords } from "../cash-words";
import { pounds } from "../dash-words";
import type { Say } from "../pl-words";

const COLUMNS =
  "lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1.1fr)_3rem] lg:gap-3";

/** Thirteen weeks: one line each on a computer, one card each on a phone. Each opens to every amount in it. */
export function CashWeeks({
  t,
  words,
  weeks,
  lowest,
  minimum,
  links,
}: {
  t: Say;
  /** "Open" and "Close", as on every row that opens. */
  words: { open: string; close: string };
  weeks: CashWeek[];
  lowest: string;
  minimum: number | null;
  links: { base: string; payments: boolean; events: boolean };
}) {
  // On a phone a week says what comes in, goes out and is left; the rest is inside.
  const cell = (label: string, value: string, className?: string, valueClass?: string) => (
    <span
      className={cn("flex items-baseline justify-between gap-3 lg:block lg:text-right", className)}
    >
      <span className="text-muted-foreground lg:sr-only">{label} </span>
      <span className={cn("whitespace-nowrap tabular-nums", valueClass)}>{value}</span>
    </span>
  );
  return (
    <div className="border-border border-t">
      <div
        aria-hidden
        className={cn(
          COLUMNS,
          "text-muted-foreground hidden px-5 py-2.5 text-sm font-semibold lg:grid",
        )}
      >
        {(["week", "open", "in", "out", "sure", "close"] as const).map((k) => (
          <span key={k} className={k === "week" ? undefined : "text-right"}>
            {t(`cash.weeks.${k}`)}
          </span>
        ))}
        <span />
      </div>
      <div className="divide-border border-border divide-y overflow-hidden rounded-b-[13px] lg:border-t">
        {weeks.map((w) => {
          const own = w.close - w.held;
          const below = minimum !== null && own < minimum;
          // The lowest day inside a week can be lower than both of its ends.
          const dips = w.lowDay.pence < Math.min(w.open, w.close);
          const dipsBelow = dips && !below && w.lowDay.pence < (minimum ?? 0);
          return (
            <details key={w.start} id={`week-${w.start}`} className="scroll-mt-24">
              <summary
                className={cn(
                  COLUMNS,
                  "hover:bg-surface-muted flex cursor-pointer list-none flex-col gap-1 px-5 py-3 focus-visible:outline-offset-[-3px] lg:min-h-14 lg:items-center [&::-webkit-details-marker]:hidden",
                  w.start === lowest && "bg-box-peach",
                )}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold tabular-nums max-lg:text-[17px]">
                    <span className="sr-only lg:hidden">{t("cash.weeks.week")} </span>
                    {formatDate(w.start)}
                    {w.start === lowest ? (
                      <span className="ml-2 text-sm font-semibold lg:ml-0 lg:block">
                        {t("cash.chart.low")}
                      </span>
                    ) : null}
                  </span>
                  <Toggle words={words} className="lg:hidden" />
                </span>
                {cell(t("cash.weeks.open"), pounds(w.open), "max-lg:hidden")}
                {cell(t("cash.weeks.in"), pounds(w.in))}
                {cell(t("cash.weeks.out"), pounds(w.out))}
                {cell(
                  t("cash.weeks.sure"),
                  sureWords(t, w),
                  "max-lg:hidden",
                  "text-sm whitespace-normal!",
                )}
                {cell(
                  t("cash.weeks.close"),
                  pounds(w.close),
                  undefined,
                  cn("font-bold", below && "text-(--danger-text)"),
                )}
                <Toggle words={words} className="hidden text-right lg:block" />
                {dips ? (
                  <span
                    className={cn(
                      "text-sm lg:col-span-full lg:-mt-1",
                      dipsBelow ? "font-semibold text-(--danger-text)" : "text-muted-foreground",
                    )}
                  >
                    {t(dipsBelow ? "cash.weeks.dipsBelow" : "cash.weeks.dips", {
                      amount: pounds(w.lowDay.pence),
                      day: formatDate(w.lowDay.day),
                    })}
                  </span>
                ) : null}
              </summary>
              <div className="border-border bg-surface-muted border-t px-5 pt-3 pb-5">
                <p className="text-muted-foreground pb-3 text-sm lg:hidden">
                  {t("cash.weeks.phone", { amount: pounds(w.open), sure: sureWords(t, w) })}
                </p>
                {w.moves.length === 0 ? (
                  <p>{t("cash.weeks.none")}</p>
                ) : (
                  <div className="grid gap-5 lg:grid-cols-2 lg:gap-8">
                    <Moves
                      t={t}
                      title={t("cash.weeks.comesIn")}
                      moves={w.moves.filter((m) => m.pence > 0)}
                      links={links}
                    />
                    <Moves
                      t={t}
                      title={t("cash.weeks.goesOut")}
                      moves={w.moves.filter((m) => m.pence <= 0)}
                      links={links}
                    />
                  </div>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}

function Toggle({
  words,
  className,
}: {
  words: { open: string; close: string };
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("text-accent-text font-bold print:hidden", className)}>
      <span className="[details[open]>summary_&]:hidden">{words.open}</span>
      <span className="hidden [details[open]>summary_&]:inline">{words.close}</span>
    </span>
  );
}

function Moves({
  t,
  title,
  moves,
  links,
}: {
  t: Say;
  title: string;
  moves: CashMove[];
  links: Parameters<typeof moveHref>[1];
}) {
  if (!moves.length) return null;
  // The same source on several days of the week is one line: a card sale arrives every working day.
  const rows = new Map<string, { move: CashMove; pence: number; days: string[] }>();
  for (const m of [...moves].sort((a, b) => a.on_day.localeCompare(b.on_day))) {
    const key = m.source_kind === "sales" ? `${m.part} ${m.what}` : `${rows.size}`;
    const row = rows.get(key);
    if (row) {
      row.pence += m.pence;
      row.days.push(m.on_day);
    } else rows.set(key, { move: m, pence: m.pence, days: [m.on_day] });
  }
  return (
    <section className="min-w-0">
      <h3 className="flex justify-between gap-3 pb-1 font-bold">
        {title}
        <span className="tabular-nums">
          {formatPence(Math.abs(moves.reduce((n, m) => n + m.pence, 0)))}
        </span>
      </h3>
      <ul className="divide-border border-border divide-y border-t">
        {[...rows.values()]
          .sort((a, b) => Math.abs(b.pence) - Math.abs(a.pence))
          .map(({ move, pence, days }, i) => {
            const href = moveHref(move, links);
            const name = moveName(t, move);
            return (
              <li key={i} className="flex items-start justify-between gap-4 py-2">
                <span className="min-w-0">
                  {href ? (
                    <Link
                      href={href}
                      className="relative font-semibold break-words underline underline-offset-4 before:absolute before:-inset-x-1 before:-inset-y-2.5"
                    >
                      {name}
                    </Link>
                  ) : (
                    <span className="font-semibold break-words">{name}</span>
                  )}
                  <span className="text-muted-foreground block text-sm">
                    {[days.length === 1 ? formatDate(days[0]) : null, moveMeta(t, move)]
                      .filter(Boolean)
                      .join(". ")}
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">
                  {formatPence(Math.abs(pence))}
                </span>
              </li>
            );
          })}
      </ul>
    </section>
  );
}
