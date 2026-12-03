import type { Metadata } from "next";
import { LabourCost } from "@/modules/hr/components/labour-cost";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  CalendarDays,
  CalendarOff,
  ChevronLeft,
  Clock,
  ChevronRight,
  Copy,
  Download,
  Send,
  Settings2,
  Timer,
  TriangleAlert,
  UserRound,
  Users,
  Wand2,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { addDays, formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import { cn } from "@/lib/utils";
import { deptClass } from "@/core/department-colours";
import { claimShift, copyPreviousWeek, publishWeek } from "@/modules/rota/actions";
import { loadRotaWeek, type RotaShift } from "@/modules/rota/data";
import { AddShiftPanel } from "@/modules/rota/components/add-shift-panel";
import { ShiftForm } from "@/modules/rota/components/shift-form";
import { DraggableShift, DropCell, RotaDnd } from "@/modules/rota/components/grid-dnd";
import { TemplatesPanel } from "@/modules/rota/components/templates-panel";
import { DayView } from "@/modules/rota/components/day-view";
import { StaffingChart } from "@/modules/rota/components/staffing-chart";
import { AssignOpenShift } from "@/modules/rota/components/assign-open-shift";
import { CellMenu, ShiftMenu } from "@/modules/rota/components/cell-menu";
import { hourlyStaffing, sortPeople, type RotaSort } from "@/modules/rota/planning";
import { ViewToolbar } from "@/modules/rota/components/view-toolbar";
import { autoFillOpenShifts } from "@/modules/rota/planning-actions";
import { parseWeek } from "@/modules/rota/week";
import { workedHours, type WtWarning } from "@/modules/rota/working-time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota");
  return { title: t("title") };
}

const hhmm = (iso: string) => isoToLondonLocal(iso).slice(11, 16);
const dayOf = (iso: string) => isoToLondonLocal(iso).slice(0, 10);

export default async function RotaPage({ params, searchParams }: PageProps<"/app/[orgSlug]/rota">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  const t = await getTranslations("rota");
  const tw = await getTranslations("rota.weekdays");
  const tk = await getTranslations("rota.warnings");
  const tlk = await getTranslations("rota.leaveKinds");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/rota`;
  const today = londonToday();
  const monday = parseWeek(sp.week, today);
  const { current } = await getCurrentProperty(ws);

  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader eyebrow={ws.organisation.name} title={t("title")} />
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }

  const data = await loadRotaWeek(ws, current.id, monday);
  const { manager, days, people: allPeople, shifts: allWeekShifts, openShifts: allOpen } = data;
  // View options (all in the URL so they can be shared and printed).
  const view = sp.view === "day" ? "day" : "week";
  const group = sp.group === "department" || sp.group === "stacked" ? sp.group : "staff";
  const deptParam = typeof sp.dept === "string" ? sp.dept : "all";
  const deptFilter =
    deptParam === "none" || data.departments.some((d) => d.id === deptParam) ? deptParam : "all";
  const selectedDay =
    typeof sp.day === "string" && days.includes(sp.day)
      ? sp.day
      : days.includes(today)
        ? today
        : days[0];
  const inDept = (s: { department_id: string | null }) =>
    deptFilter === "all" ||
    (deptFilter === "none" ? !s.department_id : s.department_id === deptFilter);
  const shifts = allWeekShifts.filter(inDept);
  const openShifts = allOpen.filter(inDept);
  const sort: RotaSort = sp.sort === "hours" || sp.sort === "start" ? sp.sort : "name";
  const shiftHours = (x: (typeof shifts)[number]) =>
    workedHours({ startsAt: x.starts_at, endsAt: x.ends_at, breakMinutes: x.break_minutes });
  const filteredPeople =
    deptFilter === "all"
      ? allPeople
      : allPeople.filter(
          (p) =>
            shifts.some((s) => s.membership_id === p.membershipId) ||
            (deptFilter !== "none" && data.memberDepts.get(p.membershipId)?.includes(deptFilter)),
        );
  const people = sortPeople(
    filteredPeople,
    sort,
    shifts.map((x) => ({
      membershipId: x.membership_id,
      startsAt: x.starts_at,
      hours: shiftHours(x),
    })),
  );
  const rotaHours = shifts.reduce((n, x) => n + shiftHours(x), 0);
  const target = filteredPeople.reduce(
    (n, p) =>
      n +
      Number(data.settings.find((x) => x.membership_id === p.membershipId)?.contracted_hours ?? 0),
    0,
  );
  const colourOf = new Map(data.departments.map((d) => [d.id, d.colour]));
  const link = (over: Record<string, string>) => {
    const q = new URLSearchParams({
      week: monday,
      view,
      day: selectedDay,
      dept: deptFilter,
      group,
      sort,
      ...over,
    });
    return `${base}?${q.toString()}`;
  };
  const name = new Map(allPeople.map((p) => [p.membershipId, p.name]));
  const dept = new Map(data.departments.map((d) => [d.id, d.name]));
  const warningsByShift = new Map<string, WtWarning[]>();
  const warningsByPerson = new Map<string, WtWarning[]>();
  for (const w of data.warnings) {
    if (w.shiftId) warningsByShift.set(w.shiftId, [...(warningsByShift.get(w.shiftId) ?? []), w]);
    warningsByPerson.set(w.membershipId, [...(warningsByPerson.get(w.membershipId) ?? []), w]);
  }
  const myClaims = new Set(
    data.claims.filter((c) => c.membership_id === ws.membershipId).map((c) => c.shift_id),
  );
  const dow = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const onLeave = (person: string, day: string) =>
    data.leave.find((l) => l.membership_id === person && l.starts_on <= day && day <= l.ends_on);
  const unavailable = (person: string, day: string) =>
    data.availability.filter(
      (a) =>
        a.membership_id === person &&
        a.weekday === dow(day) &&
        (!a.starts_on || a.starts_on <= day) &&
        (!a.ends_on || day <= a.ends_on),
    );
  const warnText = (w: WtWarning) => tk(w.kind, { value: w.value ?? 0 });
  const contracted = new Map(data.settings.map((p) => [p.membership_id, p.contracted_hours]));
  // For the shift form: who is already working, on leave or unavailable each day.
  const dayStatus: Record<string, Record<string, string>> = {};
  if (manager) {
    for (const d of days) {
      const notes: Record<string, string> = {};
      for (const p of allPeople) {
        const leave = onLeave(p.membershipId, d);
        const working = allWeekShifts.filter(
          (s) => s.membership_id === p.membershipId && dayOf(s.starts_at) === d,
        );
        if (leave?.status === "approved") notes[p.membershipId] = t("onLeave");
        else if (working.length)
          notes[p.membershipId] = t("workingAt", {
            times: working.map((s) => `${hhmm(s.starts_at)}–${hhmm(s.ends_at)}`).join(", "),
          });
        else if (data.daysOff.has(`${p.membershipId}|${d}`))
          notes[p.membershipId] = t("quick.dayOff");
        else if (unavailable(p.membershipId, d).length) notes[p.membershipId] = t("notAvailable");
      }
      dayStatus[d] = notes;
    }
  }
  const coverByDay = new Map<string, typeof data.cover>();
  for (const c of data.cover) coverByDay.set(c.date, [...(coverByDay.get(c.date) ?? []), c]);
  const draftOpen = allOpen.filter((s) => s.status === "draft").length;

  // Who a manager can name on an open shift: free people from the shift's
  // department (or whole-property staff); managers who plan every department
  // may also pick someone else to cover.
  const overlaps = (person: string, s: RotaShift) =>
    allWeekShifts.some(
      (x) =>
        x.membership_id === person &&
        x.id !== s.id &&
        x.starts_at < s.ends_at &&
        s.starts_at < x.ends_at,
    );
  const assignOptions = (s: RotaShift) => {
    const day = dayOf(s.starts_at);
    const free = allPeople.filter(
      (p) => onLeave(p.membershipId, day)?.status !== "approved" && !overlaps(p.membershipId, s),
    );
    const inDeptTeam = (id: string) => {
      const depts = data.memberDepts.get(id) ?? [];
      return !s.department_id || depts.length === 0 || depts.includes(s.department_id);
    };
    const pick = (p: (typeof allPeople)[number]) => ({
      membershipId: p.membershipId,
      name: p.name,
    });
    return {
      team: free.filter((p) => inDeptTeam(p.membershipId)).map(pick),
      others: data.scope.all ? free.filter((p) => !inDeptTeam(p.membershipId)).map(pick) : [],
    };
  };
  const assignLabels = {
    assignTo: t("assign.label"),
    choose: t("assign.choose"),
    assign: t("assign.button"),
    team: t("assign.team"),
    others: t("assign.others"),
  };
  const trainingHours = shifts
    .filter((x) => x.is_training && x.membership_id)
    .reduce((n, x) => n + shiftHours(x), 0);

  const ShiftChip = ({ s }: { s: RotaShift }) => {
    const ws_ = warningsByShift.get(s.id) ?? [];
    const label = `${hhmm(s.starts_at)}–${hhmm(s.ends_at)}`;
    const inner = (
      <>
        <span className="block font-semibold tracking-tight whitespace-nowrap tabular-nums">
          {label}
        </span>
        {s.role_label || s.department_id ? (
          <span className="text-muted-foreground block truncate text-xs">
            {[s.role_label, s.department_id ? dept.get(s.department_id) : null]
              .filter(Boolean)
              .join(" · ")}
          </span>
        ) : null}
        <span className="mt-1 flex flex-wrap gap-1">
          {s.status === "draft" ? <Badge tone="neutral">{t("draft")}</Badge> : null}
          {s.is_training ? <Badge tone="info">{t("training.badge")}</Badge> : null}
          {ws_.length ? (
            <Badge tone="warning" title={ws_.map(warnText).join("\n")}>
              <TriangleAlert aria-hidden />
              {ws_.length}
              <span className="sr-only">{ws_.map(warnText).join(". ")}</span>
            </Badge>
          ) : null}
        </span>
      </>
    );
    const cls = cn(
      "dept-tint dept-edge border-border block rounded-md border px-1.5 py-1.5 text-sm",
      deptClass(s.department_id ? colourOf.get(s.department_id) : null),
      s.status === "draft" && "border-dashed",
    );
    if (manager) {
      const day = dayOf(s.starts_at);
      const options = assignOptions(s);
      const notes = dayStatus[day] ?? {};
      return (
        <div className="relative">
          <Link
            href={`${base}/shifts/${s.id}?week=${monday}`}
            className={cn(cls, "hover:bg-surface-muted pr-7")}
          >
            {inner}
          </Link>
          <ShiftMenu
            orgSlug={slug}
            shiftId={s.id}
            date={day}
            timeLabel={label}
            currentId={s.membership_id}
            people={[...options.team, ...options.others].map((p) => ({
              ...p,
              note: notes[p.membershipId],
            }))}
            editHref={`${base}/shifts/${s.id}?week=${monday}`}
          />
        </div>
      );
    }
    return <div className={cls}>{inner}</div>;
  };

  const OpenShift = ({ s }: { s: RotaShift }) => (
    <div className="flex flex-col gap-1">
      <ShiftChip s={s} />
      {manager ? (
        <AssignOpenShift
          orgSlug={slug}
          shiftId={s.id}
          {...assignOptions(s)}
          labels={assignLabels}
        />
      ) : null}
      {!manager && s.status === "published" ? (
        myClaims.has(s.id) ? (
          <span className="text-muted-foreground text-xs">{t("requested")}</span>
        ) : (
          <ActionForm action={claimShift}>
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="shiftId" value={s.id} />
            <SubmitButton size="sm" variant="secondary" className="h-8 w-full text-xs">
              {t("claim")}
            </SubmitButton>
          </ActionForm>
        )
      ) : null}
    </div>
  );

  const DayNotes = ({ person, day }: { person: string; day: string }) => {
    const leave = onLeave(person, day);
    const blocks = unavailable(person, day);
    return (
      <>
        {data.daysOff.has(`${person}|${day}`) ? (
          <Badge tone="neutral" className="w-full justify-center">
            {t("quick.dayOff")}
          </Badge>
        ) : null}
        {leave ? (
          <Badge
            tone={leave.status === "approved" ? "info" : "neutral"}
            className="w-full justify-center"
          >
            {leave.status === "approved"
              ? (leave.type_name ?? t("onLeave"))
              : t("leaveRequestedShort")}
          </Badge>
        ) : null}
        {manager && blocks.length ? (
          <span className="text-muted-foreground block text-[11px]">
            {blocks
              .map((b) =>
                b.start_time
                  ? `${t("notAvailable")} ${b.start_time.slice(0, 5)}–${b.end_time?.slice(0, 5)}`
                  : t("notAvailableAllDay"),
              )
              .join(", ")}
          </span>
        ) : null}
      </>
    );
  };

  const personRow = (p: (typeof allPeople)[number]) => {
    const mine = shifts.filter((s) => s.membership_id === p.membershipId);
    const hours = mine.reduce(
      (sum, s) =>
        sum +
        workedHours({
          startsAt: s.starts_at,
          endsAt: s.ends_at,
          breakMinutes: s.break_minutes,
        }),
      0,
    );
    const personWarnings = (warningsByPerson.get(p.membershipId) ?? []).filter((w) => !w.shiftId);
    return (
      <tr
        key={p.membershipId}
        className={cn(
          "border-border border-b align-top",
          p.membershipId === ws.membershipId && "bg-accent/5",
        )}
      >
        <th scope="row" className="p-3 text-left font-normal">
          <span className="block truncate font-semibold">{p.name}</span>
          <span className="text-muted-foreground text-xs">
            {contracted.get(p.membershipId)
              ? t("hoursOf", {
                  n: Math.round(hours * 10) / 10,
                  of: Number(contracted.get(p.membershipId)),
                })
              : t("hours", { n: Math.round(hours * 10) / 10 })}
          </span>
          {personWarnings.map((w, i) => (
            <span key={i} className="text-warning mt-1 flex items-start gap-1 text-xs">
              <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
              {warnText(w)}
            </span>
          ))}
        </th>
        {days.map((d) => (
          <DropCell
            key={d}
            membershipId={p.membershipId}
            date={d}
            className="group space-y-1.5 p-2"
          >
            <DayNotes person={p.membershipId} day={d} />
            {mine
              .filter((s) => dayOf(s.starts_at) === d)
              .map((s) => (
                <DraggableShift key={s.id} shiftId={s.id}>
                  <ShiftChip s={s} />
                </DraggableShift>
              ))}
            {manager ? (
              <div className="flex justify-end">
                <CellMenu
                  orgSlug={slug}
                  locationId={current.id}
                  membershipId={p.membershipId}
                  name={p.name}
                  date={d}
                  dateLabel={`${tw(String(dow(d)))} ${formatDate(d).slice(0, 5)}`}
                  hasShifts={allWeekShifts.some(
                    (s) => s.membership_id === p.membershipId && dayOf(s.starts_at) === d,
                  )}
                  dayOff={data.daysOff.has(`${p.membershipId}|${d}`)}
                  onLeave={onLeave(p.membershipId, d)?.status === "approved"}
                  isSelf={p.membershipId === ws.membershipId}
                  leaveTypes={data.leaveTypes}
                  departments={data.plannable}
                  defaultDepartment={
                    (data.memberDepts.get(p.membershipId) ?? []).find((x) =>
                      data.plannable.some((dp) => dp.id === x),
                    ) ?? (data.scope.all ? null : (data.plannable[0]?.id ?? null))
                  }
                  requireDepartment={!data.scope.all}
                  weekEnd={days[6]}
                />
              </div>
            ) : null}
          </DropCell>
        ))}
      </tr>
    );
  };
  // Rows grouped by department: a person's assigned department here, else the one most of their shifts are in.
  const personDept = (id: string) => {
    const assigned = data.memberDepts.get(id)?.[0];
    if (assigned) return assigned;
    const counts = new Map<string, number>();
    for (const x of shifts.filter((x) => x.membership_id === id))
      counts.set(x.department_id ?? "none", (counts.get(x.department_id ?? "none") ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "none";
  };
  const deptGroups = [
    ...data.departments.map((d) => ({ id: d.id, name: d.name, colour: d.colour })),
    { id: "none", name: t("view.noDepartment"), colour: "slate" },
  ]
    .map((g) => ({ ...g, people: people.filter((p) => personDept(p.membershipId) === g.id) }))
    .filter((g) => g.people.length > 0);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`${ws.organisation.name} · ${current.name}`}
        title={t("title")}
        description={manager ? t("descriptionManager") : t("descriptionStaff")}
        actions={
          <span className="flex flex-wrap gap-2">
            {ws.enabledModules.has("time_attendance") && can(ws, "time.clock") ? (
              <Button asChild variant="accent">
                <Link href={`/app/${slug}/clock`}>
                  <Clock aria-hidden />
                  {t("clockIn")}
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="secondary">
              <Link href={`${base}/me`}>
                <UserRound aria-hidden />
                {t("myShifts")}
              </Link>
            </Button>
          </span>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="secondary" size="sm">
          <Link
            href={link({ week: addDays(monday, -7), day: addDays(selectedDay, -7) })}
            aria-label={t("previousWeek")}
          >
            <ChevronLeft aria-hidden />
          </Link>
        </Button>
        <p className="flex items-center gap-2 font-semibold">
          <CalendarDays className="size-4" aria-hidden />
          {t("weekOf", { start: formatDate(days[0]), end: formatDate(days[6]) })}
        </p>
        <Button asChild variant="secondary" size="sm">
          <Link
            href={link({ week: addDays(monday, 7), day: addDays(selectedDay, 7) })}
            aria-label={t("nextWeek")}
          >
            <ChevronRight aria-hidden />
          </Link>
        </Button>
        {monday !== parseWeek(undefined, today) ? (
          <Link href={base} className="text-primary text-sm font-semibold hover:underline">
            {t("thisWeek")}
          </Link>
        ) : null}
        {manager ? (
          <span className="flex flex-wrap gap-2 sm:ml-auto">
            <ActionForm action={copyPreviousWeek}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="locationId" value={current.id} />
              <input type="hidden" name="week" value={monday} />
              <SubmitButton size="sm" variant="secondary">
                <Copy aria-hidden />
                {t("copyLastWeek")}
              </SubmitButton>
            </ActionForm>
            {draftOpen ? (
              <ActionForm action={autoFillOpenShifts}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="locationId" value={current.id} />
                <input type="hidden" name="week" value={monday} />
                <SubmitButton size="sm" variant="secondary">
                  <Wand2 aria-hidden />
                  {t("fillOpen", { count: draftOpen })}
                </SubmitButton>
              </ActionForm>
            ) : null}
            <ActionForm action={publishWeek}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="locationId" value={current.id} />
              <input type="hidden" name="week" value={monday} />
              <SubmitButton size="sm" disabled={data.drafts === 0}>
                <Send aria-hidden />
                {data.drafts ? t("publish", { count: data.drafts }) : t("allPublished")}
              </SubmitButton>
            </ActionForm>
          </span>
        ) : null}
      </div>

      <ViewToolbar
        base={base}
        week={monday}
        view={view}
        day={selectedDay}
        dept={deptFilter}
        group={group}
        sort={sort}
        days={days}
        dayLabels={days.map((d) => `${tw(String(dow(d)))} ${formatDate(d).slice(0, 5)}`)}
        departments={manager ? data.plannable : data.departments}
        printHref={`${base}/print?${new URLSearchParams({ week: monday, dept: deptFilter, group: group === "stacked" ? "staff" : group }).toString()}`}
        counts={Object.fromEntries(
          days.map((d) => [d, shifts.filter((x) => dayOf(x.starts_at) === d).length]),
        )}
      />

      {manager && view === "week" ? (
        <dl
          aria-label={t("totals.title")}
          className="border-border bg-surface grid grid-cols-2 gap-3 rounded-lg border p-3 text-sm sm:grid-cols-3 lg:grid-cols-6 print:hidden"
        >
          {[
            [
              t("totals.hours"),
              target
                ? t("totals.ofTarget", {
                    n: Math.round(rotaHours * 10) / 10,
                    of: Math.round(target * 10) / 10,
                  })
                : String(Math.round(rotaHours * 10) / 10),
            ],
            [t("totals.shifts"), String(shifts.length)],
            [t("totals.open"), String(openShifts.length)],
            [
              t("totals.people"),
              String(
                new Set(shifts.filter((x) => x.membership_id).map((x) => x.membership_id)).size,
              ),
            ],
            [t("totals.drafts"), String(shifts.filter((x) => x.status === "draft").length)],
            ...(trainingHours
              ? [[t("totals.training"), String(Math.round(trainingHours * 10) / 10)]]
              : []),
          ].map(([k, v]) => (
            <div key={k} className="flex flex-col">
              <dt className="text-muted-foreground text-xs">{k}</dt>
              <dd className="text-base font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
          {target ? (
            <p className="text-muted-foreground col-span-full text-xs">{t("totals.targetHint")}</p>
          ) : null}
        </dl>
      ) : null}

      {manager ? (
        <AddShiftPanel label={t("addShift")} defaultOpen={allWeekShifts.length === 0}>
          <ShiftForm
            orgSlug={slug}
            locationId={current.id}
            days={days}
            people={allPeople}
            departments={data.plannable}
            requireDepartment={!data.scope.all}
            defaultDate={days.includes(today) ? today : days[0]}
            status={dayStatus}
          />
        </AddShiftPanel>
      ) : null}

      {manager ? (
        <TemplatesPanel
          orgSlug={slug}
          locationId={current.id}
          week={monday}
          templates={data.templates}
          canSave={allWeekShifts.length > 0}
        />
      ) : null}

      {manager && data.warnings.length ? (
        <Alert tone="warning" title={t("warningsTitle", { count: data.warnings.length })}>
          {t("warningsBody")}
        </Alert>
      ) : null}

      {view === "day" ? (
        <>
          <DayView
            day={selectedDay}
            bankHoliday={data.bankHolidays.get(selectedDay) ?? null}
            shifts={shifts.filter((x) => dayOf(x.starts_at) === selectedDay)}
            names={name}
            departments={data.departments}
            onLeave={people.flatMap((p) => {
              const l = onLeave(p.membershipId, selectedDay);
              return l && l.status === "approved"
                ? [{ name: p.name, label: l.type_name ?? tlk(l.kind as never) }]
                : [];
            })}
            unavailable={
              manager
                ? people.flatMap((p) =>
                    unavailable(p.membershipId, selectedDay).map((u) => ({
                      name: p.name,
                      when: u.start_time
                        ? `${u.start_time.slice(0, 5)}–${u.end_time?.slice(0, 5)}`
                        : t("notAvailableAllDay"),
                    })),
                  )
                : []
            }
            shiftHref={manager ? (id) => `${base}/shifts/${id}?week=${monday}` : undefined}
            trainingLabel={t("training.badge")}
            assign={
              manager
                ? (s) => (
                    <AssignOpenShift
                      orgSlug={slug}
                      shiftId={s.id}
                      {...assignOptions(s)}
                      labels={assignLabels}
                    />
                  )
                : undefined
            }
          />
          {manager ? (
            <StaffingChart
              rows={hourlyStaffing(
                selectedDay,
                shifts
                  .filter((x) => x.membership_id && !x.is_training)
                  .map((x) => ({ startsAt: x.starts_at, endsAt: x.ends_at })),
                data.requirements
                  .filter(
                    (r) =>
                      deptFilter === "all" ||
                      (deptFilter === "none" ? !r.department_id : r.department_id === deptFilter),
                  )
                  .map((r) => ({
                    weekday: r.weekday,
                    startTime: r.start_time,
                    endTime: r.end_time,
                    headcount: r.headcount,
                  })),
              )}
            />
          ) : null}
        </>
      ) : (
        <>
          {/* Desktop and tablet: the week grid */}
          <Card className="hidden md:block">
            <CardContent className="overflow-x-auto p-0">
              <RotaDnd orgSlug={slug} enabled={manager}>
                <table className="w-full min-w-[980px] table-fixed text-sm">
                  <caption className="sr-only">{t("gridCaption")}</caption>
                  <thead>
                    <tr className="border-border border-b">
                      <th scope="col" className="w-40 p-3 text-left font-semibold">
                        {t("person")}
                      </th>
                      {days.map((d) => (
                        <th
                          key={d}
                          scope="col"
                          className={cn(
                            "p-3 text-left font-semibold",
                            d === today && "text-accent-text",
                          )}
                        >
                          {tw(String(dow(d)))}
                          <span className="text-muted-foreground block text-xs font-normal">
                            {formatDate(d).slice(0, 5)}
                          </span>
                          {data.bankHolidays.get(d) ? (
                            <Badge tone="accent" className="mt-1 max-w-full truncate">
                              {data.bankHolidays.get(d)}
                            </Badge>
                          ) : null}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.cover.length ? (
                      <tr className="border-border border-b align-top">
                        <th scope="row" className="p-3 text-left font-semibold">
                          {t("cover.title")}
                        </th>
                        {days.map((d) => (
                          <td key={d} className="space-y-1 p-2">
                            {(coverByDay.get(d) ?? []).map((c) => {
                              const short = c.scheduled < c.requirement.headcount;
                              return (
                                <div
                                  key={c.requirement.id}
                                  className={cn(
                                    "rounded-md px-2 py-1 text-xs",
                                    short
                                      ? "bg-danger/12 text-danger"
                                      : "bg-success/12 text-success",
                                  )}
                                  title={t("cover.detail", {
                                    scheduled: c.scheduled,
                                    needed: c.requirement.headcount,
                                    open: c.open,
                                  })}
                                >
                                  <span className="block font-semibold tabular-nums">
                                    {c.requirement.startTime.slice(0, 5)}–
                                    {c.requirement.endTime.slice(0, 5)}
                                  </span>
                                  <span className="block truncate">
                                    {t("cover.line", {
                                      scheduled: c.scheduled,
                                      needed: c.requirement.headcount,
                                      who:
                                        c.requirement.roleLabel ??
                                        (c.requirement.departmentId
                                          ? (dept.get(c.requirement.departmentId) ?? "")
                                          : t("cover.everyone")),
                                    })}
                                  </span>
                                </div>
                              );
                            })}
                          </td>
                        ))}
                      </tr>
                    ) : null}
                    {openShifts.length || manager ? (
                      <tr className="border-border bg-surface-muted/50 border-b align-top">
                        <th scope="row" className="p-3 text-left font-semibold">
                          {t("openShifts")}
                        </th>
                        {days.map((d) => (
                          <DropCell key={d} membershipId="" date={d} className="space-y-1.5 p-2">
                            {openShifts
                              .filter((s) => dayOf(s.starts_at) === d)
                              .map((s) => (
                                <DraggableShift key={s.id} shiftId={s.id}>
                                  <OpenShift s={s} />
                                </DraggableShift>
                              ))}
                          </DropCell>
                        ))}
                      </tr>
                    ) : null}
                    {group === "stacked" ? (
                      <tr className="border-border border-b align-top">
                        <th scope="row" className="p-3 text-left font-semibold">
                          {t("view.everyone")}
                        </th>
                        {days.map((d) => (
                          <td key={d} className="space-y-1.5 p-2">
                            {shifts
                              .filter((x) => x.membership_id && dayOf(x.starts_at) === d)
                              .map((x) => (
                                <div key={x.id}>
                                  <span className="block truncate text-xs font-semibold">
                                    {name.get(x.membership_id ?? "") ?? t("someone")}
                                  </span>
                                  <ShiftChip s={x} />
                                </div>
                              ))}
                          </td>
                        ))}
                      </tr>
                    ) : group === "department" ? (
                      deptGroups.map((g) => [
                        <tr
                          key={`h-${g.id}`}
                          className="border-border bg-surface-muted/60 border-b"
                        >
                          <th colSpan={8} scope="rowgroup" className="p-2 text-left">
                            <span className="flex items-center gap-2 text-sm font-semibold">
                              <span
                                className={cn(
                                  deptClass(g.colour),
                                  "dept-swatch size-3 rounded-full",
                                )}
                                aria-hidden
                              />
                              {g.name}
                              <span className="text-muted-foreground font-normal">
                                {t("view.peopleCount", { count: g.people.length })}
                              </span>
                            </span>
                          </th>
                        </tr>,
                        ...g.people.map((p) => personRow(p)),
                      ])
                    ) : (
                      people.map((p) => personRow(p))
                    )}
                  </tbody>
                </table>
              </RotaDnd>
            </CardContent>
          </Card>

          {/* Phones: one day at a time */}
          <div className="flex flex-col gap-4 md:hidden">
            {days.map((d) => {
              const dayShifts = shifts.filter((s) => dayOf(s.starts_at) === d);
              return (
                <Card key={d}>
                  <CardHeader className="pb-2">
                    <CardTitle className={cn("text-base", d === today && "text-accent-text")}>
                      {tw(String(dow(d)))} {formatDate(d)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    {dayShifts.length === 0 ? (
                      <p className="text-muted-foreground text-sm">{t("noShiftsDay")}</p>
                    ) : (
                      dayShifts.map((s) => (
                        <div key={s.id} className="flex items-start gap-3">
                          <span className="w-28 shrink-0 pt-1.5 text-sm font-medium">
                            {s.membership_id
                              ? (name.get(s.membership_id) ?? t("someone"))
                              : t("openShift")}
                          </span>
                          <div className="min-w-0 flex-1">
                            {s.membership_id ? <ShiftChip s={s} /> : <OpenShift s={s} />}
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {manager ? (
        <LabourCost
          ws={ws}
          locationId={current.id}
          days={days}
          dayLabels={days.map((d) => `${tw(String(dow(d)))} ${formatDate(d).slice(0, 5)}`)}
          returnTo={`${base}?week=${monday}`}
        />
      ) : null}

      {manager ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("tools.title")}</CardTitle>
            <CardDescription>{t("tools.hint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button asChild variant="secondary" size="sm">
              <Link href={`${base}/planning`}>
                <Settings2 aria-hidden />
                {t("tools.planning")}
              </Link>
            </Button>
            <Button asChild variant="secondary" size="sm">
              <Link href={`${base}/leave`}>
                <CalendarOff aria-hidden />
                {t("tools.leave")}
              </Link>
            </Button>
            <Button asChild variant="secondary" size="sm">
              <Link href={`${base}/people`}>
                <Users aria-hidden />
                {t("people.open")}
              </Link>
            </Button>
            {ws.enabledModules.has("time_attendance") && can(ws, "time.manage") ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={`${base}/timesheets?week=${monday}`}>
                  <Timer aria-hidden />
                  {t("tools.timesheets")}
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="secondary" size="sm">
              <a href={`${base}/export?week=${monday}`} download>
                <Download aria-hidden />
                {t("tools.csv")}
              </a>
            </Button>
          </CardContent>
        </Card>
      ) : null}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
