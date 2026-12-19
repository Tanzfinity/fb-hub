import { getTranslations } from "next-intl/server";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import Link from "@/components/ui/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";
import { formatPence } from "@/core/money";
import { change } from "../compare";
import {
  MEASURES,
  type FigureState,
  type Measure,
  type MeasureKey,
  type SiteFigures,
} from "../figures";

type T = Awaited<ReturnType<typeof getTranslations<"performance">>>;

const num = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });

export function value(m: Measure, f: SiteFigures | null) {
  const v = f ? m.value(f) : null;
  if (v == null) return null;
  if (m.unit === "pence") return formatPence(v);
  if (m.unit === "pct") return `${num.format(v)}%`;
  return num.format(v);
}

export function ChangeBadge({
  t,
  m,
  now,
  before,
  label,
}: {
  t: T;
  m: Measure;
  now: SiteFigures;
  before: SiteFigures | null;
  label: string;
}) {
  const c = change(
    m.value(now),
    before ? m.value(before) : null,
    m.unit === "pct" ? "points" : "percent",
  );
  if (!c.direction) return null;
  const Icon = c.direction === "same" ? Minus : c.direction === "better" ? ArrowDown : ArrowUp;
  const tone =
    c.direction === "better" ? "success" : c.direction === "worse" ? "danger" : "neutral";
  const amount =
    c.value == null
      ? t("newSinceZero")
      : t(m.unit === "pct" ? "pointsChange" : "pctChange", {
          sign: c.value > 0 ? "+" : c.value < 0 ? "−" : "",
          value: num.format(Math.abs(c.value)),
        });
  return (
    <Badge tone={tone}>
      <Icon aria-hidden />
      {amount} · {t(`tone.${c.direction}`)}
      <span className="sr-only"> {label}</span>
    </Badge>
  );
}

/**
 * One site's (or the whole business's) figures: a table on wider screens, small cards on phones.
 * Figures the person may not see are left out; figures that need a step first show a note.
 */
export async function PerformanceBlock({
  title,
  current,
  previous,
  lastYear,
  states,
  links,
  headingId,
}: {
  title: string;
  current: SiteFigures;
  previous: SiteFigures | null;
  lastYear: SiteFigures | null | undefined;
  states: Record<MeasureKey, FigureState>;
  links: Partial<Record<MeasureKey, string>>;
  headingId: string;
}) {
  const t = await getTranslations("performance");
  const showLastYear = lastYear !== undefined;
  const measures = MEASURES.filter((m) => states[m.key] !== "hidden");

  const note = (m: Measure): string | null => {
    const s = states[m.key];
    if (s === "verify") return t("notes.verify");
    if (s === "off") return t("notes.off");
    if (m.key === "labourPct" && current.labourPct == null) return t("notes.noTakings");
    return null;
  };
  const extra = (m: Measure): string | null => {
    if (states[m.key] !== "shown") return null;
    if (m.key === "checksMissed" && current.checksDue != null)
      return t("checksOf", { missed: current.checksMissed ?? 0, due: current.checksDue });
    if (m.key === "waste") {
      const parts = [];
      if (current.wasteTop.length)
        parts.push(
          t("topWaste", {
            items: current.wasteTop
              .map((w) => (w.pence ? `${w.name} (${formatPence(w.pence)})` : w.name))
              .join(", "),
          }),
        );
      if (current.wasteUncosted) parts.push(t("wasteUncosted", { count: current.wasteUncosted }));
      return parts.join(" · ") || null;
    }
    if (m.key === "labour" && current.labourUncosted)
      return t("labourUncosted", { count: current.labourUncosted });
    return null;
  };
  const label = (m: Measure) =>
    links[m.key] ? (
      <Link href={links[m.key]!} className="underline-offset-2 hover:underline">
        {t(`fig.${m.key}`)}
      </Link>
    ) : (
      t(`fig.${m.key}`)
    );
  const dash = <span className="text-muted-foreground">—</span>;
  const changes = (m: Measure) => (
    <span className="inline-flex flex-wrap justify-end gap-1">
      <ChangeBadge t={t} m={m} now={current} before={previous} label={t("vsPrevious")} />
      {showLastYear ? (
        <ChangeBadge t={t} m={m} now={current} before={lastYear} label={t("vsLastYear")} />
      ) : null}
    </span>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle id={headingId} className="text-base">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {/* Wider screens: one table */}
        <div className="hidden md:block">
          <TableScroll>
            <Table aria-labelledby={headingId}>
              <TableHeader>
                <tr>
                  <TableHead>{t("cols.figure")}</TableHead>
                  <TableHead className="text-right">{t("cols.current")}</TableHead>
                  <TableHead className="text-right">{t("cols.previous")}</TableHead>
                  {showLastYear ? (
                    <TableHead className="text-right">{t("cols.lastYear")}</TableHead>
                  ) : null}
                  <TableHead className="text-right">{t("cols.change")}</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {measures.map((m) => {
                  const n = note(m);
                  const x = extra(m);
                  return (
                    <TableRow key={m.key}>
                      <TableRowHead className="font-normal">
                        <span className="block font-semibold">{label(m)}</span>
                        {x ? (
                          <span className="text-muted-foreground block text-xs">{x}</span>
                        ) : null}
                      </TableRowHead>
                      {n ? (
                        <TableCell
                          colSpan={showLastYear ? 4 : 3}
                          className="text-muted-foreground text-right text-sm"
                        >
                          {n}
                        </TableCell>
                      ) : (
                        <>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {value(m, current) ?? dash}
                          </TableCell>
                          <TableCell className="text-muted-foreground text-right tabular-nums">
                            {value(m, previous) ?? dash}
                          </TableCell>
                          {showLastYear ? (
                            <TableCell className="text-muted-foreground text-right tabular-nums">
                              {value(m, lastYear ?? null) ?? dash}
                            </TableCell>
                          ) : null}
                          <TableCell className="text-right">{changes(m)}</TableCell>
                        </>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableScroll>
        </div>

        {/* Phones: a small card per figure */}
        <ul className="flex flex-col gap-2 md:hidden" aria-labelledby={headingId}>
          {measures.map((m) => {
            const n = note(m);
            const x = extra(m);
            return (
              <li key={m.key} className="bg-surface-muted rounded-xl p-3">
                <p className="text-sm font-semibold">{label(m)}</p>
                {n ? (
                  <p className="text-muted-foreground text-sm">{n}</p>
                ) : (
                  <>
                    <p className="text-lg font-bold tabular-nums">{value(m, current) ?? "—"}</p>
                    <p className="text-muted-foreground text-xs tabular-nums">
                      {t("cols.previous")}: {value(m, previous) ?? "—"}
                      {showLastYear
                        ? ` · ${t("cols.lastYear")}: ${value(m, lastYear ?? null) ?? "—"}`
                        : ""}
                    </p>
                    {x ? <p className="text-muted-foreground text-xs">{x}</p> : null}
                    <div className="mt-1">{changes(m)}</div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
