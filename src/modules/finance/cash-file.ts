import type { Section } from "@/lib/report-file/model";
import type { CashWeek } from "./cash-flow";
import type { CashFlow } from "./cash-setup";
import { gapWords, moveMeta, moveName } from "./cash-words";
import type { Say } from "./pl-words";

/** The cash flow as tables of a file. Pure. `day`: how a day is written in it. */
export function cashSections(
  t: Say,
  flow: CashFlow,
  weeks: CashWeek[],
  day: (iso: string) => string,
): Section[] {
  const minimum = flow.settings.lowest_pence;
  return [
    {
      heading: t("cash.file.weeks"),
      columns: [
        { label: t("cash.weeks.week"), width: 0.8 },
        { label: t("cash.weeks.open"), kind: "pence" },
        { label: t("cash.weeks.in"), kind: "pence" },
        { label: t("cash.weeks.out"), kind: "pence" },
        { label: t("cash.file.known"), kind: "pence" },
        { label: t("cash.file.estimated"), kind: "pence" },
        { label: t("cash.weeks.close"), kind: "pence" },
        { label: t("cash.file.held"), kind: "pence" },
        { label: t("cash.figures.lowest"), width: 0.8 },
        { label: t("cash.file.lowest"), kind: "pence" },
        { label: t("cash.file.lowestHeld"), kind: "pence" },
      ],
      rows: weeks.map((w) => [
        day(w.start),
        w.open,
        w.in,
        w.out,
        w.known,
        w.estimated,
        w.close,
        w.held,
        day(w.lowDay.day),
        w.lowDay.pence,
        w.lowDay.held,
      ]),
      problems: weeks.map((w) =>
        minimum === null
          ? []
          : [
              ...(w.close - w.held < minimum ? [6] : []),
              ...(w.lowDay.pence - w.lowDay.held < minimum ? [9] : []),
            ],
      ),
    },
    {
      heading: t("cash.file.moves"),
      columns: [
        { label: t("cash.file.day") },
        { label: t("cash.file.what"), width: 2 },
        { label: t("cash.file.part"), width: 1.2 },
        { label: t("cash.file.from"), width: 1.8 },
        { label: t("cash.file.sure") },
        { label: t("cash.file.amount"), kind: "pence" },
      ],
      rows: weeks.flatMap((w) =>
        [...w.moves]
          .sort((a, b) => a.on_day.localeCompare(b.on_day))
          .map((m) => [
            day(m.on_day),
            moveName(t, m),
            t(`cash.parts.${m.part}`),
            moveMeta(t, m),
            t(`cash.file.sureWords.${m.sure}`),
            m.pence,
          ]),
      ),
    },
    ...(flow.gaps.length
      ? [
          {
            heading: t("cash.file.missing"),
            columns: [{ label: t("cash.missing.title") }],
            rows: flow.gaps.map((g) => [gapWords(t, g)]),
          },
        ]
      : []),
  ];
}
