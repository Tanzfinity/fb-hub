import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/feedback";
import { buttonVariants } from "@/components/ui/button";
import { deptClass } from "@/core/department-colours";
import { isoToLondonLocal } from "@/core/time";
import { cn } from "@/lib/utils";
import type { RotaShift } from "../data";
import { dayRows } from "../day-rows";
import type { YoungBand } from "../young-workers";

const hhmm = (iso: string) => isoToLondonLocal(iso).slice(11, 16);

/**
 * The day on a phone: a strip of the week's days, then every shift in start
 * order as a list (each part of a split shift is its own entry, marked Split),
 * with warnings in words. Managers get an Add shift button.
 */
export async function DayAgenda({
  day,
  shifts,
  names,
  departments,
  bands = [],
  warnings = {},
  dayStrip,
  shiftHref,
  addHref,
  trainingLabel,
}: {
  day: string;
  shifts: RotaShift[];
  names: Map<string, string>;
  departments: { id: string; name: string; colour: string }[];
  bands?: YoungBand[];
  warnings?: Record<string, string[]>;
  /** The week's days, each linking to its day view. */
  dayStrip: { date: string; short: string; num: string; href: string }[];
  shiftHref?: (id: string) => string;
  /** Managers: where "Add shift" goes. */
  addHref?: string;
  trainingLabel?: string;
}) {
  const t = await getTranslations("rota.view");
  const dept = new Map(departments.map((d) => [d.id, d]));
  const rows = dayRows({
    day,
    shifts,
    names,
    departments: new Map(departments.map((d) => [d.id, d.name])),
    bands,
    sort: "start",
  });
  const entries = rows
    .flatMap((r) => r.shifts.map((s) => ({ s, r })))
    .sort((a, b) => a.s.starts_at.localeCompare(b.s.starts_at) || a.s.id.localeCompare(b.s.id));

  return (
    <section className="rota-classic flex flex-col gap-3" aria-label={t("dayTitle")}>
      <nav aria-label={t("pickDay")} className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {dayStrip.map((d) => (
          <Link
            key={d.date}
            href={d.href}
            aria-current={d.date === day ? "date" : undefined}
            className={cn(
              "flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center rounded-lg border px-1 text-xs",
              d.date === day
                ? "bg-primary text-primary-foreground border-primary font-semibold"
                : "border-border bg-surface",
            )}
          >
            <span>{d.short}</span>
            <span className="text-sm font-semibold tabular-nums">{d.num}</span>
          </Link>
        ))}
      </nav>

      {addHref ? (
        <Link href={addHref} className={cn(buttonVariants({ variant: "primary" }), "w-full")}>
          <Plus aria-hidden />
          {t("agendaAdd")}
        </Link>
      ) : null}

      {entries.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("nobody")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {entries.map(({ s, r }) => {
            const d = s.department_id ? dept.get(s.department_id) : undefined;
            const warn = warnings[s.id] ?? [];
            const who = r.membershipId ? r.name || t("someone") : t("open");
            const body = (
              <>
                <span className="flex w-[58px] shrink-0 flex-col tabular-nums">
                  <span className="text-[18px] leading-6 font-bold">{hhmm(s.starts_at)}</span>
                  <span className="text-muted-foreground text-xs">{hhmm(s.ends_at)}</span>
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span
                    className={cn(
                      "truncate font-medium",
                      !r.membershipId && "text-muted-foreground italic",
                    )}
                  >
                    {who}
                  </span>
                  <span className="text-muted-foreground truncate text-xs">
                    {[s.role_label, d?.name, s.status === "draft" ? t("draft") : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {r.split || r.young || (s.is_training && trainingLabel) ? (
                    <span className="flex flex-wrap gap-1">
                      {r.split ? <Badge tone="accent">{t("split")}</Badge> : null}
                      {r.young ? (
                        <Badge tone="warning">
                          {r.young === "u16" ? t("under16") : t("under18")}
                        </Badge>
                      ) : null}
                      {s.is_training && trainingLabel ? (
                        <Badge tone="info">{trainingLabel}</Badge>
                      ) : null}
                    </span>
                  ) : null}
                  {warn.map((w, i) => (
                    <span key={i} className="text-warning text-xs font-semibold">
                      {w}
                    </span>
                  ))}
                </span>
              </>
            );
            const className = cn(
              deptClass(d?.colour),
              "dept-edge bg-surface border-border flex min-h-11 gap-3 rounded-lg border p-3",
              warn.length && "border-warning",
              s.status === "draft" && "border-dashed",
            );
            return (
              <li key={s.id}>
                {shiftHref ? (
                  <Link href={shiftHref(s.id)} className={cn(className, "hover:bg-surface-muted")}>
                    {body}
                  </Link>
                ) : (
                  <div className={className}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
