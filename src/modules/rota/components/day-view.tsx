import type { ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { deptClass } from "@/core/department-colours";
import { isoToLondonLocal } from "@/core/time";
import { cn } from "@/lib/utils";
import type { RotaShift } from "../data";
import { DAY_SORTS, dayRows, type DayRow, type DaySort } from "../day-rows";
import type { YoungBand } from "../young-workers";
import { canDrag } from "../day-drag";
import { DayTimeline, DragBar } from "./day-timeline";

const local = (iso: string) => isoToLondonLocal(iso);
const hhmm = (iso: string) => local(iso).slice(11, 16);
const minutesOn = (iso: string, day: string) => {
  const l = local(iso);
  const mins = Number(l.slice(11, 13)) * 60 + Number(l.slice(14, 16));
  return l.slice(0, 10) === day ? mins : l.slice(0, 10) > day ? 24 * 60 + mins : 0;
};
/** 270 → "4h 30m", 240 → "4h", 20 → "20m". */
export const duration = (mins: number) => {
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return [h ? `${h}h` : "", m ? `${m}m` : ""].filter(Boolean).join(" ") || "0m";
};
const worked = (s: RotaShift) =>
  Math.max(0, (Date.parse(s.ends_at) - Date.parse(s.starts_at)) / 60000 - s.break_minutes);

/**
 * Who is working on one day, as a timeline with one row per person: a split
 * shift is two bars on the same row with the time off between them. Open
 * shifts get a row each. Leave and unavailability are listed underneath.
 * Desktop only; phones get the agenda list (DayAgenda).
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
  sort = "start",
  sortHref,
  bands = [],
  warnings = {},
  rowAction,
  agenda,
  drag,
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
  sort?: DaySort;
  /** Link for each sort option (keeps the other page settings). */
  sortHref?: (s: DaySort) => string;
  /** Under-16 / under-18 bands (managers only). */
  bands?: YoungBand[];
  /** Working-time messages by shift id (managers only). */
  warnings?: Record<string, string[]>;
  /** Managers: a control on each person's row, e.g. add a second shift. */
  rowAction?: (row: DayRow, track: { from: number; to: number }) => ReactNode;
  /** The phone layout (DayAgenda), shown below the md breakpoint instead of the timeline. */
  agenda?: ReactNode;
  /** Managers: drag shifts to new times or people (owner, 15/12/2026). Needs shiftHref. */
  drag?: {
    orgSlug: string;
    locationId: string;
    week: string;
    locked: boolean;
    plannable: (string | null)[];
    allDepartments: boolean;
    days: { date: string; label: string }[];
  };
}) {
  const t = await getTranslations("rota.view");
  const dept = new Map(departments.map((d) => [d.id, d]));
  const rows = dayRows({
    day,
    shifts,
    names,
    departments: new Map(departments.map((d) => [d.id, d.name])),
    bands,
    sort,
  });
  const startMin = Math.min(7 * 60, ...shifts.map((s) => minutesOn(s.starts_at, day)));
  const endMin = Math.max(23 * 60, ...shifts.map((s) => minutesOn(s.ends_at, day)));
  const from = Math.floor(startMin / 60);
  const to = Math.min(Math.ceil(endMin / 60), 30);
  const span = (to - from) * 60;
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const pct = (m: number) => `${((m - from * 60) / span) * 100}%`;
  const working = rows.filter((r) => r.membershipId).length;

  const bar = (s: RotaShift) => {
    const d = s.department_id ? dept.get(s.department_id) : undefined;
    const a = minutesOn(s.starts_at, day);
    const b = minutesOn(s.ends_at, day);
    const warn = warnings[s.id] ?? [];
    const label = [
      s.break_minutes
        ? t("barBreak", { worked: duration(worked(s)), brk: duration(s.break_minutes) })
        : duration(worked(s)),
      s.role_label,
      d?.name,
      s.status === "draft" ? t("draft") : null,
      s.is_training ? trainingLabel : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const time = `${hhmm(s.starts_at)}–${hhmm(s.ends_at)}`;
    const className = cn(
      "absolute inset-y-1 flex items-center overflow-hidden rounded-md border px-2 text-xs whitespace-nowrap",
      // From 768 px a solid block (`raised.css`); the tints are for phones and paper.
      deptClass(d?.colour),
      "block-3d",
      warn.length
        ? "block-3d-changed bg-warning-tint border-warning text-foreground border-2"
        : "dept-tint dept-edge border-border",
      s.status === "draft" && "block-3d-draft border-dashed",
    );
    const style = { left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` };
    const content = (
      <>
        <span className="sr-only">{time} · </span>
        <span className="truncate">{label}</span>
        {warn.length ? (
          <>
            <TriangleAlert
              className="block-mark mr-1 size-3.5 shrink-0 max-md:hidden print:hidden"
              aria-hidden
            />
            <span className="sr-only"> · {warn.join(" · ")}</span>
          </>
        ) : null}
      </>
    );
    const title = [time, label, ...warn].join("\n");
    const scope = drag
      ? {
          locked: drag.locked,
          plannable: new Set(drag.plannable),
          allDepartments: drag.allDepartments,
        }
      : null;
    if (shiftHref && scope && canDrag(s, scope)) {
      const l = ((a - from * 60) / span) * 100;
      return (
        <DragBar
          key={s.id}
          shift={s}
          left={l}
          width={((b - from * 60) / span) * 100 - l}
          span={span}
          href={shiftHref(s.id)}
          className={className}
          title={title}
        >
          {content}
        </DragBar>
      );
    }
    return shiftHref ? (
      <Link
        key={s.id}
        href={shiftHref(s.id)}
        className={cn(className, "hover:brightness-95")}
        style={style}
        title={title}
      >
        {content}
      </Link>
    ) : (
      <span key={s.id} className={className} style={style} title={title}>
        {content}
      </span>
    );
  };

  /** The dashed line between two bars of a split shift, with the time off. */
  const gap = (a: RotaShift, b: RotaShift) => {
    const x = minutesOn(a.ends_at, day);
    const y = minutesOn(b.starts_at, day);
    if (y <= x) return null;
    return (
      <span
        key={`${a.id}-gap`}
        className="pointer-events-none absolute inset-y-0 flex items-center justify-center"
        style={{ left: pct(x), width: `calc(${pct(y)} - ${pct(x)})` }}
      >
        <span className="border-rota-mark absolute inset-x-1 top-1/2 border-t-2 border-dashed" />
        <span className="bg-surface text-accent-text relative rounded px-1 text-[11px] font-semibold whitespace-nowrap">
          {t("timeOff", { time: duration(y - x) })}
        </span>
      </span>
    );
  };

  return (
    <Card raised={false} className="rota-shape">
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-baseline justify-between gap-2 text-base">
          <span className="flex flex-wrap items-center gap-2">
            {t("dayTitle")}
            {bankHoliday ? <Badge tone="accent">{bankHoliday}</Badge> : null}
          </span>
          <span className="text-muted-foreground text-sm font-normal">
            {t("daySummary", { people: working, shifts: shifts.length })}
          </span>
        </CardTitle>
        {sortHref && rows.length > 1 ? (
          <nav
            aria-label={t("daySort")}
            className={cn("flex flex-wrap items-center gap-1 text-xs", agenda && "max-md:hidden")}
          >
            <span className="text-muted-foreground mr-1">{t("daySort")}</span>
            {DAY_SORTS.map((s) => (
              <Link
                key={s}
                href={sortHref(s)}
                aria-current={s === sort ? "true" : undefined}
                className={cn(
                  "rounded-full border px-2.5 py-1",
                  s === sort
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border hover:bg-surface-muted",
                )}
              >
                {t(`daySorts.${s}`)}
              </Link>
            ))}
          </nav>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {agenda ? <div className="md:hidden">{agenda}</div> : null}
        {rows.length === 0 ? (
          <p className={cn("text-muted-foreground text-sm", agenda && "max-md:hidden")}>
            {t("nobody")}
          </p>
        ) : (
          <TimelineWrap drag={drag} names={names} agenda={!!agenda}>
            <div
              role="region"
              aria-label={t("dayGrid")}
              tabIndex={0}
              className={cn(
                "relative overflow-x-auto focus-visible:-outline-offset-2",
                agenda && "max-md:hidden",
              )}
            >
              <div className="min-w-[900px]">
                {/* Hour scale */}
                <div className="relative ml-[290px] h-6 text-[11px]" aria-hidden>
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
                  {rows.map((r) => {
                    const first = r.shifts[0];
                    const d = first.department_id ? dept.get(first.department_id) : undefined;
                    const who = r.membershipId ? r.name || t("someone") : t("open");
                    const picker = !r.membershipId && assign ? assign(first) : null;
                    const action = r.membershipId && rowAction ? rowAction(r, { from, to }) : null;
                    return (
                      <li
                        key={r.membershipId ?? first.id}
                        className="border-border/60 flex items-stretch gap-2 border-b pb-1.5 last:border-b-0"
                      >
                        <div className="flex w-[282px] shrink-0 items-start gap-2">
                          <span
                            className={cn(
                              deptClass(d?.colour),
                              "dept-tint dept-edge border-border mt-1 w-16 shrink-0 truncate rounded border px-1 py-0.5 text-center text-[11px]",
                            )}
                            title={d?.name ?? t("noDepartment")}
                          >
                            {d?.name ?? "—"}
                          </span>
                          <span className="flex w-24 shrink-0 flex-col text-xs leading-5 tabular-nums">
                            {r.shifts.map((s) => (
                              <span key={s.id}>
                                {hhmm(s.starts_at)}–{hhmm(s.ends_at)}
                              </span>
                            ))}
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col gap-1">
                            <span
                              className={cn(
                                "truncate text-sm leading-6",
                                r.membershipId ? "font-medium" : "text-muted-foreground italic",
                              )}
                            >
                              {who}
                            </span>
                            {r.split || r.young ? (
                              <span className="flex flex-wrap gap-1">
                                {r.split ? <Badge tone="accent">{t("split")}</Badge> : null}
                                {r.young ? (
                                  <Badge tone="warning">
                                    {r.young === "u16" ? t("under16") : t("under18")}
                                  </Badge>
                                ) : null}
                              </span>
                            ) : null}
                            {picker}
                          </span>
                        </div>
                        <div
                          className="bg-surface-muted/50 relative min-h-10 flex-1 rounded-md"
                          aria-label={who}
                          role="group"
                          data-day-track=""
                          data-member={r.membershipId ?? ""}
                        >
                          {hours.map((h) => (
                            <span
                              key={h}
                              className="bg-border absolute inset-y-0 w-px"
                              style={{ left: pct(h * 60) }}
                              aria-hidden
                            />
                          ))}
                          {action}
                          {r.shifts.map((s, i) => [i > 0 ? gap(r.shifts[i - 1], s) : null, bar(s)])}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </TimelineWrap>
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

/** The drag timeline for managers; everyone else sees the timeline as it was. */
function TimelineWrap({
  drag,
  names,
  agenda,
  children,
}: {
  drag?: {
    orgSlug: string;
    locationId: string;
    week: string;
    days: { date: string; label: string }[];
  };
  names: Map<string, string>;
  agenda: boolean;
  children: ReactNode;
}) {
  if (!drag) return <>{children}</>;
  return (
    <div className={cn("flex flex-col gap-3", agenda && "max-md:hidden")}>
      <DayTimeline
        orgSlug={drag.orgSlug}
        locationId={drag.locationId}
        week={drag.week}
        names={[...names]}
        days={drag.days}
      >
        {children}
      </DayTimeline>
    </div>
  );
}
