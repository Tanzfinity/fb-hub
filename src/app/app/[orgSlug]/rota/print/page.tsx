import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { PageHelp } from "@/components/help/page-help";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Label, Select } from "@/components/ui/form-controls";
import { TableScroll } from "@/components/ui/table-scroll";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { deptClass } from "@/core/department-colours";
import { matchesDept, memberInDept, parseDeptFilter } from "@/modules/rota/dept-filter";
import { formatDate, formatDateTime, isoToLondonLocal, londonToday, nowMs } from "@/core/time";
import { cn } from "@/lib/utils";
import { loadRotaWeek, type RotaShift } from "@/modules/rota/data";
import { parseWeek } from "@/modules/rota/week";
import { workedHours } from "@/modules/rota/working-time";
import { leaveLabel, leaveTypeNames } from "@/modules/rota/leave-label";
import { PrintButton } from "@/modules/time/components/print-button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota.print");
  return { title: t("title") };
}

const local = (iso: string) => isoToLondonLocal(iso);
const hhmm = (iso: string) => local(iso).slice(11, 16);
const dayOf = (iso: string) => local(iso).slice(0, 10);

/**
 * The weekly rota laid out for printing (A4, portrait or landscape), for one
 * department or all of them, optionally one page per day, with or without
 * leave and unavailability. Staff can print the published rota; managers can
 * include drafts.
 */
export default async function PrintRotaPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/rota/print">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  const t = await getTranslations("rota.print");
  const tr = await getTranslations("rota");
  const tw = await getTranslations("rota.weekdays");
  const tlk = await getTranslations("rota.leaveKinds");
  const base = `/app/${ws.organisation.slug}/rota`;
  const monday = parseWeek(sp.week, londonToday());
  const { current } = await getCurrentProperty(ws);
  if (!current) return <p>{tr("noProperty")}</p>;
  const data = await loadRotaWeek(ws, current.id, monday);

  const orient = sp.orient === "portrait" ? "portrait" : "landscape";
  const group = sp.group === "department" ? "department" : "staff";
  const dayByDay = sp.days === "each";
  const showLeave = sp.leave !== "0";
  const showReasons = sp.reasons === "1";
  const withDrafts = data.manager && sp.drafts === "1";
  const deptSel = parseDeptFilter(sp.dept, data.departments);
  const dept = deptSel.param;
  const inDept = (s: { department_id: string | null }) => matchesDept(deptSel, s.department_id);
  const shifts = data.shifts.filter((s) => inDept(s) && (withDrafts || s.status === "published"));
  const people = data.people.filter(
    (p) =>
      shifts.some((s) => s.membership_id === p.membershipId) ||
      memberInDept(deptSel, data.memberDepts.get(p.membershipId)),
  );
  const deptName = new Map(data.departments.map((d) => [d.id, d.name]));
  const colourOf = new Map(data.departments.map((d) => [d.id, d.colour]));
  const dow = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const title = deptSel.all
    ? t("allDepartments")
    : [
        ...deptSel.ids.map((id) => deptName.get(id) ?? ""),
        ...(deptSel.none ? [t("noDepartment")] : []),
      ].join(", ");
  // Names for every type on this week's leave rows (archived types keep their name).
  const typeNames = leaveTypeNames(
    data.leave.flatMap((l) =>
      l.leave_type_id && l.type_name ? [{ id: l.leave_type_id, name: l.type_name }] : [],
    ),
  );
  const leaveOn = (person: string, day: string) =>
    data.leave.find(
      (l) =>
        l.membership_id === person &&
        l.status === "approved" &&
        l.starts_on <= day &&
        day <= l.ends_on,
    );
  const blocksOn = (person: string, day: string) =>
    data.availability.filter(
      (a) =>
        a.membership_id === person &&
        (a.weekday === null || a.weekday === dow(day)) &&
        (!a.starts_on || a.starts_on <= day) &&
        (!a.ends_on || day <= a.ends_on),
    );
  const personDept = (id: string) =>
    data.memberDepts.get(id)?.[0] ??
    shifts.find((s) => s.membership_id === id && s.department_id)?.department_id ??
    "none";
  const groups =
    group === "department"
      ? [
          ...data.departments.map((d) => ({ id: d.id, name: d.name, colour: d.colour })),
          { id: "none", name: t("noDepartment"), colour: "slate" },
        ]
          .map((g) => ({ ...g, people: people.filter((p) => personDept(p.membershipId) === g.id) }))
          .filter((g) => g.people.length)
      : [{ id: "all", name: "", colour: "slate", people }];
  const openShifts = shifts.filter((s) => !s.membership_id);

  const cell = (person: string | null, day: string) => {
    const mine = shifts.filter(
      (s) => (person ? s.membership_id === person : !s.membership_id) && dayOf(s.starts_at) === day,
    );
    const leave = person && showLeave ? leaveOn(person, day) : undefined;
    const blocks = person && showLeave && data.manager ? blocksOn(person, day) : [];
    return (
      <td key={`${person ?? "open"}-${day}`} className="border-border border p-1 align-top">
        {leave ? (
          // Owner decision M5: the leave type is always printed (Holiday leave, Statutory sick
          // leave, …); "Show reasons" now covers unavailability notes only.
          <span className="block text-[11px] font-semibold">
            {leaveLabel(leave, typeNames, tlk(leave.kind as never))}
          </span>
        ) : null}
        {blocks.map((b, i) => (
          <span key={i} className="text-muted-foreground block text-[10px]">
            {b.start_time
              ? `${t("unavailable")} ${b.start_time.slice(0, 5)}–${b.end_time?.slice(0, 5)}`
              : t("unavailableAllDay")}
            {showReasons && b.note ? ` · ${b.note}` : ""}
          </span>
        ))}
        {mine.map((s: RotaShift) => (
          <span
            key={s.id}
            className={cn(
              deptClass(s.department_id ? colourOf.get(s.department_id) : null),
              "dept-tint dept-edge mb-0.5 block rounded-sm px-1 py-0.5 text-[11px] leading-tight print:px-0.5",
            )}
          >
            <span className="font-semibold tabular-nums">
              {hhmm(s.starts_at)}–{hhmm(s.ends_at)}
            </span>
            {s.role_label ? (
              <span className="block text-[10px] break-words">{s.role_label}</span>
            ) : null}
            {s.status === "draft" ? <span className="block italic">{tr("draft")}</span> : null}
          </span>
        ))}
      </td>
    );
  };

  const hoursOf = (person: string, days: string[]) =>
    Math.round(
      shifts
        .filter((s) => s.membership_id === person && days.includes(dayOf(s.starts_at)))
        .reduce(
          (sum, s) =>
            sum +
            workedHours({
              startsAt: s.starts_at,
              endsAt: s.ends_at,
              breakMinutes: s.break_minutes,
            }),
          0,
        ) * 10,
    ) / 10;

  const table = (days: string[]) => (
    // On a phone the preview scrolls sideways at the size of the sheet; paper always fits.
    <TableScroll label={t("preview")}>
      <table
        className={cn(
          "w-full table-fixed border-collapse text-xs print:min-w-0",
          days.length > 1 && "min-w-[46rem]",
        )}
      >
        <thead>
          <tr>
            <th className="border-border w-32 border p-1 text-left">{t("person")}</th>
            {days.map((d) => (
              <th key={d} className="border-border border p-1 text-left">
                {tw(String(dow(d)))} {formatDate(d).slice(0, 5)}
                {data.bankHolidays.get(d) ? (
                  <span className="block text-[10px] font-normal">{data.bankHolidays.get(d)}</span>
                ) : null}
              </th>
            ))}
            <th className="border-border w-14 border p-1 text-right">{t("hours")}</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => [
            group === "department" ? (
              <tr key={`g-${g.id}`}>
                <th colSpan={days.length + 2} className="border-border border p-1 text-left">
                  <span className="flex items-center gap-1.5">
                    <span
                      className={cn(deptClass(g.colour), "dept-swatch size-2.5 rounded-full")}
                      aria-hidden
                    />
                    {g.name}
                  </span>
                </th>
              </tr>
            ) : null,
            ...g.people.map((p) => (
              <tr key={`${g.id}-${p.membershipId}`} className="break-inside-avoid">
                <th scope="row" className="border-border border p-1 text-left font-medium">
                  {p.name}
                </th>
                {days.map((d) => cell(p.membershipId, d))}
                <td className="border-border border p-1 text-right tabular-nums">
                  {hoursOf(p.membershipId, days)}
                </td>
              </tr>
            )),
          ])}
          {openShifts.some((s) => days.includes(dayOf(s.starts_at))) ? (
            <tr>
              <th scope="row" className="border-border border p-1 text-left italic">
                {t("open")}
              </th>
              {days.map((d) => cell(null, d))}
              <td className="border-border border p-1" />
            </tr>
          ) : null}
        </tbody>
      </table>
    </TableScroll>
  );

  const heading = (sub: string) => (
    <header className="mb-2 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
      <div>
        <p className="text-xs font-semibold">
          {ws.organisation.name} · {current.name}
        </p>
        <h2 className="text-xl font-bold">{t("heading", { department: title })}</h2>
      </div>
      <p className="text-right text-xs">{sub}</p>
    </header>
  );
  const weekLabel = tr("weekOf", {
    start: formatDate(data.days[0]),
    end: formatDate(data.days[6]),
  });

  return (
    <div className="flex flex-col gap-6">
      <style>{`@page { size: A4 ${orient}; margin: 10mm; } @media print { html, body { background: #fff !important; } main#main { max-width: none !important; padding: 0 !important; } }`}</style>
      <div className="flex flex-col gap-4 print:hidden">
        <Link
          href={`${base}?week=${monday}`}
          className="text-primary flex items-center gap-1 self-start text-sm font-semibold hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden />
          {tr("backToRota")}
        </Link>
        <div className="-my-1.5 flex items-center justify-between gap-3 sm:-my-1">
          <h1 className="text-[26px] font-semibold tracking-tight sm:text-[30px]">{t("title")}</h1>
          <PageHelp />
        </div>
        {data.awayFailed ? <Alert tone="warning">{tr("visitorsAwayFailed")}</Alert> : null}
        <form
          method="get"
          className="bg-surface shadow-card grid gap-4 rounded-(--radius-box) border border-(--card-edge) p-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <input type="hidden" name="week" value={monday} />
          <div className="flex flex-col gap-1">
            <Label htmlFor="p-dept">{t("department")}</Label>
            <Select id="p-dept" name="dept" defaultValue={dept}>
              <option value="all">{t("allDepartments")}</option>
              {!deptSel.all && deptSel.ids.length + Number(deptSel.none) > 1 ? (
                <option value={dept}>{title}</option>
              ) : null}
              {data.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
              <option value="none">{t("noDepartment")}</option>
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="p-group">{t("group")}</Label>
            <Select id="p-group" name="group" defaultValue={group}>
              <option value="staff">{t("groups.staff")}</option>
              <option value="department">{t("groups.department")}</option>
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="p-orient">{t("page")}</Label>
            <Select id="p-orient" name="orient" defaultValue={orient}>
              <option value="landscape">{t("landscape")}</option>
              <option value="portrait">{t("portrait")}</option>
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="p-days">{t("layout")}</Label>
            <Select id="p-days" name="days" defaultValue={dayByDay ? "each" : "week"}>
              <option value="week">{t("wholeWeek")}</option>
              <option value="each">{t("dayByDay")}</option>
            </Select>
          </div>
          <input type="hidden" name="leave" value="0" />
          <CheckboxTile name="leave" value="1" label={t("showLeave")} defaultChecked={showLeave} />
          <CheckboxTile
            name="reasons"
            value="1"
            label={t("showReasons")}
            defaultChecked={showReasons}
          />
          {data.manager ? (
            <CheckboxTile
              name="drafts"
              value="1"
              label={t("includeDrafts")}
              defaultChecked={withDrafts}
            />
          ) : null}
          <div className="flex items-end gap-3 sm:col-span-2 lg:col-span-4">
            <Button type="submit" variant="secondary">
              {t("update")}
            </Button>
            <PrintButton label={t("printNow")} />
          </div>
        </form>
        <p className="text-muted-foreground text-sm">{t("preview")}</p>
      </div>

      <div className="paper p-2">
        {dayByDay ? (
          data.days.map((d) => (
            <section key={d} className="break-after-page pb-6">
              {heading(`${tw(String(dow(d)))} ${formatDate(d)}`)}
              {table([d])}
            </section>
          ))
        ) : (
          <section>
            {heading(weekLabel)}
            {table(data.days)}
          </section>
        )}
        <p className="mt-3 text-[10px]">
          {t("printed", { when: formatDateTime(new Date(nowMs()).toISOString()) })}
          {withDrafts ? ` · ${t("draftNote")}` : ""}
        </p>
      </div>
    </div>
  );
}
