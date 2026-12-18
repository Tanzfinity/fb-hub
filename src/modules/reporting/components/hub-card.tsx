import { Suspense } from "react";
import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  BadgeCheck,
  Calculator,
  BedDouble,
  CalendarDays,
  CalendarOff,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Gauge,
  ListChecks,
  ListTodo,
  Lock,
  MessagesSquare,
  Package,
  PartyPopper,
  PoundSterling,
  ShieldAlert,
  ShieldCheck,
  SprayCan,
  Thermometer,
  TriangleAlert,
  Truck,
  Users,
  Wheat,
  Wrench,
  Flower2,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { IconCircle } from "@/components/ui/icon-circle";
import Link from "@/components/ui/link";
import { problemCount, type ReportFormat } from "@/lib/report-file/model";
import type { BuildContext } from "@/modules/reporting/reports/context";
import type { ReportDef } from "@/modules/reporting/reports/registry";

const MENU: ReportFormat[] = ["xlsx", "csv", "pdf"];

const ICONS: Record<string, LucideIcon> = {
  operations: ClipboardCheck,
  "food-safety": ShieldCheck,
  allergens: Wheat,
  attendance: Users,
  certificates: BadgeCheck,
  rota: CalendarDays,
  timesheets: Clock,
  payroll: PoundSterling,
  "labour-cost": BarChart3,
  checklists: ListChecks,
  tasks: ListTodo,
  issues: TriangleAlert,
  handovers: MessagesSquare,
  maintenance: Wrench,
  audits: ClipboardList,
  housekeeping: BedDouble,
  spa: Flower2,
  events: PartyPopper,
  stock: Package,
  "dish-costing": Calculator,
  "temperature-log": Thermometer,
  "delivery-checks": Truck,
  "haccp-suppliers": ShieldCheck,
  cleaning: SprayCan,
  "corrective-actions": ShieldAlert,
  "leave-sickness": CalendarOff,
  "labour-budget": Gauge,
};

/**
 * The report's problem count for the hub's period and property: red with the number when
 * something is outside its limits, plain text when nothing is (owner, 10/12/2026). Streams in
 * after the page so the hub never waits for every report.
 */
async function ProblemCount({ def, ctx }: { def: ReportDef; ctx: BuildContext }) {
  const t = await getTranslations("reportScreens.common");
  let count: number;
  try {
    count = problemCount(await def.build(ctx));
  } catch {
    return <p className="text-muted-foreground text-[13px]">{t("countFailed")}</p>;
  }
  if (count > 0)
    return (
      <p className="text-danger text-[13px] font-semibold">
        {def.usesPeriod ? t("problemsInPeriod", { count }) : t("problemsNow", { count })}
      </p>
    );
  return (
    <p className="text-muted-foreground text-[13px]">
      {def.usesPeriod ? t("noProblemsInPeriod") : t("noProblemsNow")}
    </p>
  );
}

/** One report on the hub: name, purpose, problem count, Open and a Download menu. */
export async function HubCard({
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
  const locked = def.pay && ctx.ws.user.aal !== "aal2";
  const open = `${base}/${def.key}?${query}`;
  return (
    <Card className="grid grid-cols-[2.75rem_minmax(0,1fr)] content-start gap-x-3 gap-y-1 p-4">
      <IconCircle icon={ICONS[def.key] ?? BarChart3} className="row-span-2 rounded-xl" />
      <h3 className="text-[15px] font-bold">{name}</h3>
      <p className="text-muted-foreground text-[13px]">
        {t(`cards.${def.key}` as Parameters<typeof t>[0])}
      </p>
      <p className="text-muted-foreground col-start-2 text-xs">
        {def.usesPeriod ? t("usesPeriod") : t("usesNow")}
      </p>
      {locked ? (
        <div
          role="note"
          className="border-warning/30 bg-warning/9 col-span-2 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-[13px]"
        >
          <Lock aria-hidden className="text-warning size-4 shrink-0" />
          <span className="min-w-0 flex-1">{t("locked")}</span>
          <Link
            href={turnOnHref}
            className="text-accent-text inline-flex min-h-11 items-center font-bold underline underline-offset-4 sm:min-h-9"
          >
            {t("turnOn")}
          </Link>
        </div>
      ) : (
        <>
          <div className="col-start-2 mt-1">
            <Suspense
              fallback={
                <p className="text-muted-foreground text-[13px]">{ts("common.counting")}</p>
              }
            >
              <ProblemCount def={def} ctx={ctx} />
            </Suspense>
          </div>
          <div className="col-span-2 mt-2 flex flex-wrap items-center gap-2">
            <Button asChild size="sm" className="h-11 sm:h-10">
              <Link href={open} aria-label={t("openLabel", { name })}>
                {t("open")}
              </Link>
            </Button>
            <details className="group relative">
              <summary
                aria-label={t("downloadLabel", { name })}
                className="border-accent-text bg-surface text-accent-text hover:bg-tint inline-flex h-11 cursor-pointer list-none items-center gap-1.5 rounded-(--radius-button) border px-4 text-sm font-bold sm:h-10 [&::-webkit-details-marker]:hidden"
              >
                {t("download")}
                <ChevronDown
                  aria-hidden
                  className="size-4 transition-transform group-open:rotate-180"
                />
              </summary>
              <ul className="border-border bg-surface absolute top-full left-0 z-20 mt-1.5 min-w-44 rounded-lg border p-1 shadow-lg">
                {MENU.map((f) => {
                  const label = t(`formats.${f}`);
                  return (
                    <li key={f}>
                      <a
                        href={`${base}/${def.key}/download?${query}&format=${f}`}
                        download
                        aria-label={t("downloadAs", { name, format: label })}
                        className="hover:bg-surface-muted flex min-h-11 items-center justify-between gap-3 rounded-md px-3 text-sm"
                      >
                        {label}
                        <span className="text-muted-foreground text-xs">.{f}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </details>
          </div>
        </>
      )}
    </Card>
  );
}
