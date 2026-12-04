import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { deptClass } from "@/core/department-colours";
import { isoToLondonLocal } from "@/core/time";
import { cn } from "@/lib/utils";
import type { RotaShift } from "../data";

const local = (iso: string) => isoToLondonLocal(iso);
const minutesOn = (iso: string, day: string) => {
  const l = local(iso);
  const mins = Number(l.slice(11, 13)) * 60 + Number(l.slice(14, 16));
  return l.slice(0, 10) === day ? mins : l.slice(0, 10) > day ? 24 * 60 + mins : 0;
};

/**
 * Who is working on one day, as a timeline: one bar per shift, coloured by
 * department, with leave and unavailability underneath.
 */
export async function DayView({
  day,
  shifts,
  names,
  departments,
  onLeave,
  bankHoliday,
  unavailable,
  shiftHref,
  trainingLabel,
  assign,
}: {
  day: string;
  shifts: RotaShift[];
  names: Map<string, string>;
  departments: { id: string; name: string; colour: string }[];
  onLeave: { name: string; label: string }[];
  /** The bank holiday on this day, if any. */
  bankHoliday?: string | null;
  unavailable: { name: string; when: string }[];
  /** Managers get a link to each shift. */
  shiftHref?: (id: string) => string;
  /** Shown on training shifts. */
  trainingLabel?: string;
  /** Managers get a picker under each open shift to name someone from their team. */
  assign?: (s: RotaShift) => ReactNode;
}) {
  const t = await getTranslations("rota.view");
  const dept = new Map(departments.map((d) => [d.id, d]));
  const sorted = [...shifts].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const startMin = Math.min(7 * 60, ...sorted.map((s) => minutesOn(s.starts_at, day)));
  const endMin = Math.max(23 * 60, ...sorted.map((s) => minutesOn(s.ends_at, day)));
  const from = Math.floor(startMin / 60);
  const to = Math.min(Math.ceil(endMin / 60), 30);
  const span = (to - from) * 60;
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const pct = (m: number) => `${((m - from * 60) / span) * 100}%`;
  const working = new Set(sorted.filter((s) => s.membership_id).map((s) => s.membership_id)).size;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-baseline justify-between gap-2 text-base">
          <span className="flex flex-wrap items-center gap-2">
            {t("dayTitle")}
            {bankHoliday ? <Badge tone="accent">{bankHoliday}</Badge> : null}
          </span>
          <span className="text-muted-foreground text-sm font-normal">
            {t("daySummary", { people: working, shifts: sorted.length })}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {sorted.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("nobody")}</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[640px]">
              {/* Hour scale */}
              <div className="relative ml-40 h-6 text-[11px]" aria-hidden>
                {hours.slice(0, -1).map((h) => (
                  <span
                    key={h}
                    className="text-muted-foreground absolute -translate-x-1/2 tabular-nums"
                    style={{ left: pct(h * 60) }}
                  >
                    {String(h % 24).padStart(2, "0")}
                  </span>
                ))}
              </div>
              <ul className="flex flex-col gap-1.5" aria-label={t("dayTitle")}>
                {sorted.map((s) => {
                  const d = s.department_id ? dept.get(s.department_id) : undefined;
                  const a = minutesOn(s.starts_at, day);
                  const b = minutesOn(s.ends_at, day);
                  const label = `${local(s.starts_at).slice(11, 16)}–${local(s.ends_at).slice(11, 16)}`;
                  const who = s.membership_id
                    ? (names.get(s.membership_id) ?? t("someone"))
                    : t("open");
                  const detail = [s.role_label, d?.name].filter(Boolean).join(" · ");
                  const bar = (
                    <>
                      <span className="font-semibold tabular-nums">{label}</span>
                      {detail ? (
                        <span className="text-muted-foreground truncate"> · {detail}</span>
                      ) : null}
                      {s.status === "draft" ? (
                        <span className="text-muted-foreground"> · {t("draft")}</span>
                      ) : null}
                      {s.is_training && trainingLabel ? (
                        <span className="font-semibold"> · {trainingLabel}</span>
                      ) : null}
                    </>
                  );
                  const barClass = cn(
                    deptClass(d?.colour),
                    "dept-tint dept-edge border-border absolute inset-y-0 flex items-center overflow-hidden rounded-md border px-2 text-xs whitespace-nowrap",
                    s.status === "draft" && "border-dashed",
                  );
                  const picker = !s.membership_id && assign ? assign(s) : null;
                  return (
                    <li key={s.id} className="flex items-start gap-2">
                      <div className="flex w-38 shrink-0 flex-col gap-1">
                        <span
                          className={cn(
                            "flex h-9 items-center truncate text-sm",
                            s.membership_id ? "font-medium" : "text-muted-foreground italic",
                          )}
                        >
                          {who}
                        </span>
                        {picker}
                      </div>
                      <div className="bg-surface-muted/50 relative h-9 flex-1 rounded-md">
                        {hours.map((h) => (
                          <span
                            key={h}
                            className="bg-border absolute inset-y-0 w-px"
                            style={{ left: pct(h * 60) }}
                            aria-hidden
                          />
                        ))}
                        {shiftHref ? (
                          <Link
                            href={shiftHref(s.id)}
                            className={cn(barClass, "hover:brightness-95")}
                            style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` }}
                          >
                            {bar}
                          </Link>
                        ) : (
                          <span
                            className={barClass}
                            style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` }}
                          >
                            {bar}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}
        {onLeave.length ? (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">{t("onLeave")}</span>
            {onLeave.map((l, i) => (
              <Badge key={i} tone="info">
                {l.name} · {l.label}
              </Badge>
            ))}
          </p>
        ) : null}
        {unavailable.length ? (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">{t("unavailable")}</span>
            {unavailable.map((u, i) => (
              <Badge key={i} tone="neutral">
                {u.name} · {u.when}
              </Badge>
            ))}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
