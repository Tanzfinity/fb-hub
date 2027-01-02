import { checkPeriod } from "@/modules/reporting/reports/covers";
import { Suspense } from "react";
import { ChevronDown } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { BoxRow } from "@/components/ui/box-row";
import { buttonVariants } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { downloadHref } from "@/lib/report-file/download-href";
import { problemCount, type ReportFormat } from "@/lib/report-file/model";
import { cn } from "@/lib/utils";
import type { BuildContext } from "@/modules/reporting/reports/context";
import type { ReportDef } from "@/modules/reporting/reports/registry";
import { twoStepOk } from "@/core/two-step";

const MENU: ReportFormat[] = ["xlsx", "csv", "pdf"];
const HALF = "flex flex-row gap-2.5 px-4 pt-1 pb-4 md:gap-2 md:p-0";
const BUTTON = cn(buttonVariants({ variant: "secondary" }), "flex-1 md:flex-none");

/**
 * The report's problem count for the page's period and property: red with the number when
 * something is outside its limits, quiet when nothing is (owner, 10/12/2026). Streams in after
 * the page so the list never waits for every report.
 */
async function ProblemCount({ def, ctx }: { def: ReportDef; ctx: BuildContext }) {
  const t = await getTranslations("reportScreens.common");
  let count: number;
  try {
    checkPeriod(def.maxDays, ctx.scope.from, ctx.scope.to);
    count = problemCount(await def.build(ctx));
  } catch {
    return <span className="text-muted-foreground font-medium">{t("countFailed")}</span>;
  }
  if (count > 0)
    return (
      <span className="text-(--danger-text)">
        <span className="md:hidden">{t("problemsShort", { count })}</span>
        <span className="max-md:hidden">
          {def.usesPeriod ? t("problemsInPeriod", { count }) : t("problemsNow", { count })}
        </span>
      </span>
    );
  return (
    <span className="text-muted-foreground font-medium">
      <span className="md:hidden">{t("noProblemsShort")}</span>
      <span className="max-md:hidden">
        {def.usesPeriod ? t("noProblemsInPeriod") : t("noProblemsNow")}
      </span>
    </span>
  );
}

/** One report: its name, what it covers, its problem count, Open and a Download menu. */
export async function ReportRow({
  def,
  ctx,
  query,
  base,
  turnOnHref,
}: {
  def: ReportDef;
  ctx: BuildContext;
  /** Period and property, already encoded. */
  query: string;
  base: string;
  turnOnHref: string;
}) {
  const t = await getTranslations("reportsHub");
  const ts = await getTranslations("reportScreens");
  const name = ts(`names.${def.key}` as Parameters<typeof ts>[0]);
  const about = t(`cards.${def.key}` as Parameters<typeof t>[0]);
  const sub = def.usesPeriod ? about : `${about} ${t("usesNow")}.`;
  const open = `${base}/${def.key}?${query}`;

  if (def.pay && !twoStepOk(ctx.ws))
    return (
      <BoxRow
        href={turnOnHref}
        title={name}
        sub={`${sub} ${t(def.group === "finance" ? "lockedFinance" : "locked")}`}
        word={null}
        open={t("turnOn")}
        buttons={
          <div className={HALF}>
            <Link href={turnOnHref} aria-label={t("turnOnLabel", { name })} className={BUTTON}>
              {t("turnOn")}
            </Link>
          </div>
        }
      />
    );

  return (
    <BoxRow
      href={open}
      title={name}
      sub={sub}
      word={
        def.uncounted ? null : (
          <Suspense
            fallback={
              <span className="text-muted-foreground font-medium">{ts("common.counting")}</span>
            }
          >
            <ProblemCount def={def} ctx={ctx} />
          </Suspense>
        )
      }
      open={t("open")}
      buttons={
        <div className={HALF}>
          <Link href={open} aria-label={t("openLabel", { name })} className={BUTTON}>
            {t("open")}
          </Link>
          <details className="group relative flex-1 md:flex-none">
            <summary
              aria-label={t("downloadLabel", { name })}
              className={cn(
                BUTTON,
                "w-full cursor-pointer list-none [&::-webkit-details-marker]:hidden",
              )}
            >
              {t("download")}
              <ChevronDown aria-hidden className="transition-transform group-open:rotate-180" />
            </summary>
            <ul className="border-border bg-surface absolute top-full right-0 z-20 mt-1.5 min-w-44 rounded-(--radius-box) border p-1 shadow-lg">
              {MENU.map((f) => {
                const label = t(`formats.${f}`);
                return (
                  <li key={f}>
                    <a
                      href={downloadHref(`${base}/${def.key}/download?${query}`, f)}
                      download
                      aria-label={t("downloadAs", { name, format: label })}
                      className="hover:bg-surface-muted flex min-h-11 items-center justify-between gap-3 rounded-(--radius-button) px-3"
                    >
                      {label}
                      <span className="text-muted-foreground text-sm">.{f}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </details>
        </div>
      }
    />
  );
}
