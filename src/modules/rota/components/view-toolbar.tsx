import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CalendarDays, CalendarRange, Calendar, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/form-controls";
import { AutoSubmitSelect } from "@/components/forms/auto-submit-select";
import { deptClass } from "@/core/department-colours";
import { cn } from "@/lib/utils";

/**
 * Week or day view, which department, how to group, and printing. Everything
 * is in the URL, so the view can be bookmarked, shared or printed as seen.
 */
export async function ViewToolbar({
  base,
  week,
  view,
  day,
  dept,
  group,
  sort,
  days,
  dayLabels,
  departments,
  printHref,
  counts,
}: {
  base: string;
  week: string;
  view: "week" | "day";
  day: string;
  dept: string;
  group: string;
  sort: string;
  days: string[];
  dayLabels: string[];
  departments: { id: string; name: string; colour: string }[];
  printHref: string;
  /** Shifts per day (for the day picker). */
  counts: Record<string, number>;
}) {
  const t = await getTranslations("rota.view");
  const href = (over: Record<string, string>) =>
    `${base}?${new URLSearchParams({ week, view, day, dept, group, sort, ...over }).toString()}`;
  return (
    <div className="border-border bg-surface flex flex-col gap-3 rounded-lg border p-3 print:hidden">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground text-xs font-medium">{t("show")}</span>
          <div
            className="border-border flex overflow-hidden rounded-md border"
            role="group"
            aria-label={t("show")}
          >
            {(
              [
                ["week", CalendarRange],
                ["day", CalendarDays],
              ] as const
            ).map(([v, Icon]) => (
              <Link
                key={v}
                href={href({ view: v })}
                aria-current={view === v ? "true" : undefined}
                className={cn(
                  "flex h-9 items-center gap-1.5 px-3 text-sm font-semibold",
                  view === v ? "bg-primary text-primary-foreground" : "hover:bg-surface-muted",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {t(v)}
              </Link>
            ))}
            {(["fortnight", "month"] as const).map((span) => (
              <Link
                key={span}
                href={`${base}/range?${new URLSearchParams({ start: week, span, dept }).toString()}`}
                className="hover:bg-surface-muted border-border flex h-9 items-center gap-1.5 border-l px-3 text-sm font-semibold"
              >
                <Calendar className="size-4" aria-hidden />
                {t(span)}
              </Link>
            ))}
          </div>
        </div>
        <form action={base} method="get" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="week" value={week} />
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="day" value={day} />
          <div className="flex flex-col gap-1">
            <Label htmlFor="rota-dept" className="text-muted-foreground text-xs">
              {t("department")}
            </Label>
            <AutoSubmitSelect
              id="rota-dept"
              name="dept"
              defaultValue={dept}
              className="h-9 w-48 text-sm"
            >
              <option value="all">{t("allDepartments")}</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
              <option value="none">{t("noDepartment")}</option>
            </AutoSubmitSelect>
          </div>
          {view === "week" ? (
            <div className="flex flex-col gap-1">
              <Label htmlFor="rota-group" className="text-muted-foreground text-xs">
                {t("group")}
              </Label>
              <AutoSubmitSelect
                id="rota-group"
                name="group"
                defaultValue={group}
                className="h-9 w-48 text-sm"
              >
                <option value="staff">{t("groups.staff")}</option>
                <option value="department">{t("groups.department")}</option>
                <option value="stacked">{t("groups.stacked")}</option>
                <option value="role">{t("groups.role")}</option>
                <option value="shiftGroup">{t("groups.shiftGroup")}</option>
              </AutoSubmitSelect>
            </div>
          ) : (
            <input type="hidden" name="group" value={group} />
          )}
          {view === "week" ? (
            <div className="flex flex-col gap-1">
              <Label htmlFor="rota-sort" className="text-muted-foreground text-xs">
                {t("sort")}
              </Label>
              <AutoSubmitSelect
                id="rota-sort"
                name="sort"
                defaultValue={sort}
                className="h-9 w-44 text-sm"
              >
                <option value="name">{t("sorts.name")}</option>
                <option value="hours">{t("sorts.hours")}</option>
                <option value="start">{t("sorts.start")}</option>
              </AutoSubmitSelect>
            </div>
          ) : (
            <input type="hidden" name="sort" value={sort} />
          )}
          <noscript>
            <Button type="submit" size="sm" variant="secondary">
              {t("apply")}
            </Button>
          </noscript>
        </form>
        <Button asChild variant="secondary" size="sm" className="sm:ml-auto">
          <Link href={printHref}>
            <Printer aria-hidden />
            {t("print")}
          </Link>
        </Button>
      </div>
      {view === "day" ? (
        <nav aria-label={t("pickDay")} className="flex gap-1 overflow-x-auto">
          {days.map((d, i) => (
            <Link
              key={d}
              href={href({ day: d })}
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
                {t("shiftsCount", { count: counts[d] ?? 0 })}
              </span>
            </Link>
          ))}
        </nav>
      ) : null}
      {departments.length ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label={t("legend")}>
          {departments.map((d) => (
            <li key={d.id} className="flex items-center gap-1.5">
              <span
                className={cn(deptClass(d.colour), "dept-swatch size-3 rounded-full")}
                aria-hidden
              />
              {d.name}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
