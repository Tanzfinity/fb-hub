import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Clock, Download, Printer, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/form-controls";
import { DateSteps } from "@/components/ui/date-steps";
import { DepartmentIcon } from "@/components/ui/department-icon";
import { AutoSubmitSelect } from "@/components/forms/auto-submit-select";
import { deptClass } from "@/core/department-colours";
import { addDays, formatDate } from "@/core/time";
import { cn } from "@/lib/utils";
import { pillParam } from "../head";
import { moreItem } from "./more-item";
import { MoreSection } from "./more-menu";
import { headButton } from "./head-button";

/**
 * The rota page head's server pieces (FINAL-rota board, owner 12/12/2026): the week buttons,
 * Print, the links in the More menu, the department pills and the day picker. Everything is in
 * the URL, so a view can be bookmarked, shared or printed as seen.
 */

const withoutWeek = (href: string) => {
  const [path, query] = href.split("?");
  const q = new URLSearchParams(query);
  q.delete("week");
  return `${path}?${q}`;
};

/** The week between its two arrows, in the size of the head's other buttons. */
export async function RotaNav({
  monday,
  prevHref,
  nextHref,
  nowHref,
  hereHref,
  day: selected,
}: {
  monday: string;
  prevHref: string;
  nextHref: string;
  /** This week, when another one is on show. */
  nowHref: string | null;
  /** The address on show; choosing a date changes only its week. */
  hereHref: string;
  /** The day on show in the day view: there the date box chooses a day, and its week follows. */
  day: string | null;
}) {
  const t = await getTranslations("rota");
  const day = (d: string) => formatDate(d).slice(0, 5);
  return (
    <DateSteps
      previous={{ href: prevHref, label: t("previousWeek") }}
      next={{ href: nextHref, label: t("nextWeek") }}
      now={nowHref ? { href: nowHref, label: t("thisWeek") } : null}
      pick={
        selected
          ? { href: withoutWeek(hereHref), name: "day", value: selected }
          : { href: hereHref, name: "week", value: monday, week: true }
      }
      className="col-span-2 text-sm"
    >
      {t("weekOf", { start: day(monday), end: day(addDays(monday, 6)) })}
    </DateSteps>
  );
}

/** Print: the existing print page for this week, department filter and grouping. */
export async function PrintButton({ href }: { href: string }) {
  const tv = await getTranslations("rota.view");
  return (
    <Link href={href} aria-label={tv("print")} className={headButton}>
      <Printer aria-hidden />
      {tv("printShort")}
    </Link>
  );
}

/** The More menu's links: the view, grouping and sort, clock in, my shifts and downloads. */
export async function RotaMoreLinks({
  base,
  week,
  view,
  day,
  dept,
  group,
  sort,
  clockHref,
  downloads,
}: {
  base: string;
  week: string;
  view: "week" | "day";
  day: string;
  /** The department filter as it goes in the URL ("all" or a comma list). */
  dept: string;
  group: string;
  sort: string;
  /** Clock in and out, for people who clock (time and attendance on). */
  clockHref: string | null;
  /** The week's CSV and Excel downloads (rota managers). */
  downloads: { csv: string; xlsx: string } | null;
}) {
  const t = await getTranslations("rota");
  const tv = await getTranslations("rota.view");
  const viewLink = (label: string, to: string, current: boolean) => (
    <Link
      key={label}
      href={to}
      aria-current={current ? "page" : undefined}
      className={cn(moreItem, current && "bg-surface-muted font-semibold")}
    >
      {label}
    </Link>
  );
  return (
    <>
      <MoreSection title={tv("moreView")}>
        {viewLink(
          tv("month"),
          `${base}/range?${new URLSearchParams({ start: week, span: "month", dept }).toString()}`,
          false,
        )}
      </MoreSection>
      {view === "week" ? (
        <MoreSection title={tv("moreArrange")}>
          <form action={base} method="get" className="flex flex-col gap-2 px-2 pb-1">
            <input type="hidden" name="week" value={week} />
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="day" value={day} />
            <input type="hidden" name="dept" value={dept} />
            <div className="flex flex-col gap-1">
              <Label htmlFor="rota-group" className="text-muted-foreground text-xs">
                {tv("group")}
              </Label>
              <AutoSubmitSelect
                id="rota-group"
                name="group"
                defaultValue={group}
                className="h-11 w-full text-base sm:h-9 sm:text-sm"
              >
                <option value="department">{tv("groups.department")}</option>
                <option value="staff">{tv("groups.staff")}</option>
                <option value="stacked">{tv("groups.stacked")}</option>
                <option value="role">{tv("groups.role")}</option>
                <option value="shiftGroup">{tv("groups.shiftGroup")}</option>
              </AutoSubmitSelect>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="rota-sort" className="text-muted-foreground text-xs">
                {tv("sort")}
              </Label>
              <AutoSubmitSelect
                id="rota-sort"
                name="sort"
                defaultValue={sort}
                className="h-11 w-full text-base sm:h-9 sm:text-sm"
              >
                <option value="name">{tv("sorts.name")}</option>
                <option value="hours">{tv("sorts.hours")}</option>
                <option value="start">{tv("sorts.start")}</option>
              </AutoSubmitSelect>
            </div>
            <noscript>
              <Button type="submit" size="sm" variant="secondary" className={headButton}>
                {tv("apply")}
              </Button>
            </noscript>
          </form>
        </MoreSection>
      ) : null}
      <MoreSection title={tv("moreOpen")}>
        {clockHref ? (
          <Link href={clockHref} className={moreItem}>
            <Clock aria-hidden />
            {t("clockIn")}
          </Link>
        ) : null}
        <Link href={`${base}/me`} className={moreItem}>
          <UserRound aria-hidden />
          {t("myShifts")}
        </Link>
        {downloads ? (
          <>
            <a href={downloads.csv} download className={moreItem}>
              <Download aria-hidden />
              {t("tools.csv")}
            </a>
            <a href={downloads.xlsx} download className={moreItem}>
              <Download aria-hidden />
              {t("tools.xlsx")}
            </a>
          </>
        ) : null}
      </MoreSection>
    </>
  );
}

/**
 * "All departments", then one pill per department in its own colour. Tapping a pill shows only
 * that department; tapping more adds them (any number), tapping a chosen one again takes it away,
 * and "All departments" shows everyone again (the existing `dept` filter).
 */
export async function DeptPills({
  departments,
  filter,
  href,
}: {
  departments: { id: string; name: string; colour: string; kind: string; spa: boolean }[];
  filter: { all: boolean; ids: string[]; none: boolean };
  href: (dept: string) => string;
}) {
  const tv = await getTranslations("rota.view");
  const pills = departments;
  return (
    <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between print:hidden">
      <div role="group" aria-labelledby="rota-depts" className="flex flex-wrap items-center gap-2">
        <span
          id="rota-depts"
          className="text-muted-foreground mr-1 text-xs font-bold tracking-[0.08em] uppercase"
        >
          {tv("departmentsLabel")}
        </span>
        <Link
          href={href("all")}
          aria-current={filter.all ? "true" : undefined}
          className={cn(
            "bg-surface border-border text-foreground hover:bg-surface-muted flex h-11 items-center rounded-full border px-3.5 text-sm font-medium sm:h-8",
            filter.all && "border-primary bg-primary/8 ring-primary font-semibold ring-1",
          )}
        >
          {tv("allDepartments")}
        </Link>
        {pills.map((d) => {
          const on = d.id === "none" ? !filter.all && filter.none : filter.ids.includes(d.id);
          return (
            <Link
              key={d.id}
              href={href(pillParam(filter, d.id))}
              aria-current={on ? "true" : undefined}
              className={cn(
                deptClass(d.colour),
                "dept-pill bg-surface border-border text-foreground hover:bg-surface-muted flex h-11 items-center gap-2 rounded-full border pr-3.5 pl-3 text-sm font-medium sm:h-8",
                on && "dept-tint border-(--dept) ring-1 ring-(--dept)",
              )}
            >
              {/* Phones: a colour bar. From 768 px: the department's icon in its place. */}
              <span className="dept-swatch h-3.5 w-1.5 rounded-[3px]" aria-hidden />
              <DepartmentIcon kind={d.kind} spa={d.spa} className="dept-pill-icon hidden" />
              {d.name}
            </Link>
          );
        })}
      </div>
      <p className="text-muted-foreground text-xs">{tv("pillsHint")}</p>
    </div>
  );
}

/** The day view's day picker. */
export async function DayStrip({
  days,
  dayLabels,
  day,
  counts,
  href,
}: {
  days: string[];
  dayLabels: string[];
  day: string;
  counts: Record<string, number>;
  href: (day: string) => string;
}) {
  const tv = await getTranslations("rota.view");
  return (
    <nav aria-label={tv("pickDay")} className="flex gap-1 overflow-x-auto print:hidden">
      {days.map((d, i) => (
        <Link
          key={d}
          href={href(d)}
          aria-current={d === day ? "date" : undefined}
          className={cn(
            "flex min-w-16 flex-col items-center rounded-md border px-2 py-1 text-xs",
            d === day
              ? "border-primary bg-primary/5 font-semibold"
              : "border-border hover:bg-surface-muted",
          )}
        >
          <span>{dayLabels[i]}</span>
          <span className="text-muted-foreground">
            {tv("shiftsCount", { count: counts[d] ?? 0 })}
          </span>
        </Link>
      ))}
    </nav>
  );
}
