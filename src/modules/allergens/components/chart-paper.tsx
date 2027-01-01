import { useTranslations } from "next-intl";
import { formatDate } from "@/core/time";
import { cn } from "@/lib/utils";
import { ALLERGEN_KEYS, type AllergenKey } from "../constants";
import type { ChartRow } from "../data";
import { matrixCell } from "../format";

type Words = ReturnType<typeof useTranslations<"allergens">>;

const HALF = ALLERGEN_KEYS.length / 2;
/** Seven allergens to a table: all 14 beside each other do not fit across A4. */
export const PAPER_PARTS: readonly (readonly AllergenKey[])[] = [
  ALLERGEN_KEYS.slice(0, HALF),
  ALLERGEN_KEYS.slice(HALF),
];

/** What a cell says: "Contains (wheat)", "May contain", or a dash. */
export function cellWords(t: Words, cell: ReturnType<typeof matrixCell>) {
  if (!cell) return t("chart.none");
  const kinds = cell.kinds.map((k) => t(`kinds.${k}` as Parameters<Words>[0]));
  return `${cell.status === "contains" ? t("chart.yes") : t("chart.may")}${
    kinds.length ? ` (${kinds.join(", ")})` : ""
  }`;
}

/** Under a dish's name: "Mains · version 1, 01/01/2027 · Needs review". */
export function dishLine(t: Words, r: ChartRow) {
  return [
    r.category,
    t("chart.version", { number: r.versionNo, date: formatDate(r.approvedAt) }),
    r.needsReview ? t("status.needsReview") : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The chart on paper, upright or sideways: two tables that always fit. The line that says which
 * part this is, and where the other allergens are, is in the table's head, so it is on every sheet.
 */
export function ChartPaper({ rows, note }: { rows: ChartRow[]; note: string }) {
  const t = useTranslations("allergens");
  return (
    <div className="hidden flex-col gap-6 text-[9pt] leading-snug print:flex">
      <p>{note}</p>
      {PAPER_PARTS.map((keys, part) => (
        <table key={keys[0]} className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" colSpan={keys.length + 1} className="pb-1.5 text-left font-semibold">
                {t("chart.part", {
                  part: part + 1,
                  first: t(`columnNames.${keys[0]}`),
                  last: t(`columnNames.${keys[keys.length - 1]}`),
                  other: 2 - part,
                })}
              </th>
            </tr>
            <tr>
              <th scope="col" className="border-border w-[26%] border p-1.5 text-left align-bottom">
                {t("chart.dish")}
              </th>
              {keys.map((k) => (
                <th
                  key={k}
                  scope="col"
                  className="border-border border p-1.5 text-left align-bottom"
                >
                  {t(`columnNames.${k}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="break-inside-avoid align-top">
                <th scope="row" className="border-border border p-1.5 text-left break-words">
                  <span className="block">{r.name}</span>
                  <span className="text-muted-foreground block text-[8pt] font-normal">
                    {dishLine(t, r)}
                  </span>
                </th>
                {keys.map((k) => {
                  const cell = matrixCell(r.allergens, k);
                  return (
                    <td
                      key={k}
                      className={cn(
                        "border-border border p-1.5",
                        cell?.status === "contains" && "font-bold",
                      )}
                    >
                      {cellWords(t, cell)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}
