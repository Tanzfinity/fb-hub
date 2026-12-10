import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  BadgeCheck,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Lock,
  PoundSterling,
  ShieldCheck,
  Users,
  Wheat,
} from "lucide-react";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { IconCircle } from "@/components/ui/icon-circle";
import type { ReportCard as Report, ReportKey } from "@/core/report-catalogue";
import type { ReportFormat } from "@/lib/report-file/model";

/** Menu order on the hub (Excel first, as people most often want it). */
const MENU: ReportFormat[] = ["xlsx", "csv", "pdf"];

const ICONS: Record<ReportKey, LucideIcon> = {
  operations: ClipboardCheck,
  foodSafety: ShieldCheck,
  allergens: Wheat,
  workforce: Users,
  competency: BadgeCheck,
  rota: CalendarDays,
  timesheets: Clock,
  payroll: PoundSterling,
  labourCost: BarChart3,
};

export type ReportCardText = {
  name: string;
  purpose: string;
  uses: string;
  open: string;
  openLabel: string;
  download: string;
  downloadLabel: string;
  formats: Record<ReportFormat, { label: string; aria: string }>;
  locked: string;
  turnOn: string;
};

/**
 * One report on the Reports hub: what it is, what it covers, an Open link and a
 * Download menu (a plain <details>, so it works before scripts load). A locked
 * Pay card shows how to turn on the two-step sign-in instead of the downloads.
 */
export function ReportCard({
  report,
  text,
  turnOnHref,
}: {
  report: Report;
  text: ReportCardText;
  turnOnHref: string;
}) {
  return (
    <Card className="grid grid-cols-[2.75rem_minmax(0,1fr)] content-start gap-x-3 gap-y-1 p-4">
      <IconCircle icon={ICONS[report.key]} className="row-span-2 rounded-xl" />
      <h3 className="text-[15px] font-bold">{text.name}</h3>
      <p className="text-muted-foreground text-[13px]">{text.purpose}</p>
      <p className="text-muted-foreground col-start-2 text-xs">{text.uses}</p>
      {report.locked ? (
        <div
          role="note"
          className="border-warning/30 bg-warning/9 col-span-2 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-[13px]"
        >
          <Lock aria-hidden className="text-warning size-4 shrink-0" />
          <span className="min-w-0 flex-1">{text.locked}</span>
          <Link
            href={turnOnHref}
            className="text-accent-text inline-flex min-h-11 items-center font-bold underline underline-offset-4 sm:min-h-9"
          >
            {text.turnOn}
          </Link>
        </div>
      ) : (
        <div className="col-span-2 mt-2 flex flex-wrap items-center gap-2">
          <Button asChild size="sm" className="h-11 sm:h-10">
            <Link href={report.open} aria-label={text.openLabel}>
              {text.open}
            </Link>
          </Button>
          {report.downloads ? (
            <details className="group relative">
              <summary
                aria-label={text.downloadLabel}
                className="border-accent-text bg-surface text-accent-text hover:bg-tint inline-flex h-11 cursor-pointer list-none items-center gap-1.5 rounded-(--radius-button) border px-4 text-sm font-bold sm:h-10 [&::-webkit-details-marker]:hidden"
              >
                {text.download}
                <ChevronDown
                  aria-hidden
                  className="size-4 transition-transform group-open:rotate-180"
                />
              </summary>
              <ul className="border-border bg-surface absolute top-full left-0 z-20 mt-1.5 min-w-44 rounded-lg border p-1 shadow-lg">
                {MENU.map((f) => (
                  <li key={f}>
                    <a
                      href={report.downloads![f]}
                      download
                      aria-label={text.formats[f].aria}
                      className="hover:bg-surface-muted flex min-h-11 items-center justify-between gap-3 rounded-md px-3 text-sm"
                    >
                      {text.formats[f].label}
                      <span className="text-muted-foreground text-xs">.{f}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      )}
    </Card>
  );
}
