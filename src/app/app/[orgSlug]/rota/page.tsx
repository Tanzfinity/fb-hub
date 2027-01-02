import { workspaceCovers } from "@/core/department-limits";
import type { Metadata } from "next";
import { LabourCost } from "@/modules/hr/components/labour-cost";
import Link from "@/components/ui/link";
import { getFormatter, getTranslations } from "next-intl/server";
import {
  CalendarOff,
  ClipboardList,
  PoundSterling,
  History,
  Settings2,
  Timer,
  FlaskConical,
  Info,
  TriangleAlert,
  Users,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { LoadProblem } from "@/components/load-problem";
import { getCurrentProperty } from "@/core/properties";
import {
  addDays,
  formatDate,
  isoToLondonLocal,
  londonLocalToIso,
  londonToday,
  nowMs,
} from "@/core/time";
import { cn } from "@/lib/utils";
import { claimShift } from "@/modules/rota/actions";
import { loadRotaWeek, type RotaShift } from "@/modules/rota/data";
import { loadForecastMeals, loadWeekCalendar } from "@/modules/rota/calendar";
import { eventsByDay, mealGuests, weekDinners } from "@/modules/rota/guests";
import { busyDays } from "@/modules/rota/busy-days";
import { AddShiftPanel } from "@/modules/rota/components/add-shift-panel";
import { ShiftForm } from "@/modules/rota/components/shift-form";
import { TemplatesPanel } from "@/modules/rota/components/templates-panel";
import { DayView } from "@/modules/rota/components/day-view";
import { RowAddShift } from "@/modules/rota/components/row-add-shift";
import { DayAgenda } from "@/modules/rota/components/day-agenda";
import { DAY_SORTS, type DaySort } from "@/modules/rota/day-rows";
import { StaffingChart } from "@/modules/rota/components/staffing-chart";
import { AssignOpenShift } from "@/modules/rota/components/assign-open-shift";
import {
  RotaBoard,
  type BoardPerson,
  type RotaBoardProps,
} from "@/modules/rota/components/rota-board";
import { hourlyStaffing, sortPeople, type RotaSort } from "@/modules/rota/planning";
import {
  DayStrip,
  DeptPills,
  PrintButton,
  RotaMoreLinks,
  RotaNav,
} from "@/modules/rota/components/view-toolbar";
import { RotaHead } from "@/modules/rota/components/rota-head";
import { ViewPicker } from "@/modules/rota/components/view-picker";
import { MoreMenu } from "@/modules/rota/components/more-menu";
import { rotaHeadLine, weekState } from "@/modules/rota/head";
import { parseWeek } from "@/modules/rota/week";
import { coversWholeProperty } from "@/modules/rota/scope";
import { canOpenDepartment } from "@/core/department-access";
import { matchesDept, memberInDept, parseDeptFilter } from "@/modules/rota/dept-filter";
import { workedHours } from "@/modules/rota/working-time";
import type { RotaWarning } from "@/modules/rota/young-workers";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { dayWeather } from "@/core/weather";
import { PmsDayLine } from "@/modules/pms/components/pms-day-line";
import { NoticeButton } from "@/modules/rota/components/notice-button";
import { getFigures, type PmsDailyFigures } from "@/modules/pms/queries";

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
  // The day's date box sends only the day: its week follows.
  const monday = parseWeek(sp.week ?? sp.day, today);
  const { current } = await getCurrentProperty(ws);

  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }

  const supabaseTags = await createClient();
  const planner = can(ws, "rota.manage");
  // Someone who runs one department plans without the property's budget and guest forecast.
  const limited = planner && !coversWholeProperty(ws, current.id);
  const pmsOn = ws.enabledModules.has("pms") && can(ws, "pms.view");
  // Planning tags are for rota managers only (RLS returns nothing to others).
  const eventsOn = ws.enabledModules.has("events");
  const [
    data,
    tagRows,
    tagMemberRows,
    calendar,
    pmsRead,
    mealsRead,
    eventRows,
    weatherRead,
    sitePosition,
  ] = await Promise.all([
    loadRotaWeek(ws, current.id, monday),
    loaded(
      planner
        ? supabaseTags
            .from("rota_tags")
            .select("id, name, colour")
            .eq("organisation_id", ws.organisation.id)
            .order("name")
        : Promise.resolve({ data: [] as { id: string; name: string; colour: string }[] }),
    ),
    loaded(
      planner
        ? fetchAll((a, b) =>
            supabaseTags
              .from("rota_tag_members")
              .select("tag_id, membership_id")
              .eq("organisation_id", ws.organisation.id)
              .order("tag_id")
              .order("membership_id")
              .range(a, b),
          )
        : Promise.resolve({ data: [] as { tag_id: string; membership_id: string }[] }),
    ),
    loadWeekCalendar(ws, current.id, monday),
    // Hotel figures for the week, in the same round trip. A failed read says so (figuresFailed).
    // From the night before Monday: breakfast guests are the previous night's in-house guests.
    pmsOn
      ? getFigures(ws.organisation.id, [current.id], addDays(monday, -1), addDays(monday, 6)).catch(
          () => null,
        )
      : Promise.resolve([] as PmsDailyFigures[]),
    // Guests per meal (rota managers, by RLS) and the week's events (Events module, by RLS).
    loadForecastMeals(ws.organisation.id, current.id, monday, addDays(monday, 6)),
    eventsOn
      ? loaded(
          supabaseTags
            .from("ev_events")
            .select("title, status, starts_at, guests, final_guests")
            .eq("organisation_id", ws.organisation.id)
            .eq("location_id", current.id)
            .in("status", ["confirmed", "completed"])
            .gte("starts_at", londonLocalToIso(`${monday}T00:00`) ?? monday)
            .lt("starts_at", londonLocalToIso(`${addDays(monday, 7)}T00:00`) ?? addDays(monday, 7))
            .order("starts_at")
            .order("id"),
        ).then((r) => r.data ?? [])
      : Promise.resolve([]),
    // Met Office forecast for the week (weather-sync fills it). A failed read says so (figuresFailed).
    supabaseTags
      .from("weather_forecasts")
      .select("day, symbol_code, max_c, min_c, wind_mph, gust_mph")
      .eq("location_id", current.id)
      .gte("day", monday)
      .lte("day", addDays(monday, 6))
      .order("day")
      .then((r) => (r.error ? null : (r.data ?? []))),
    // Whether the site has a Clock-in position (managers only: the hint links to Clock-in).
    planner
      ? supabaseTags
          .from("clock_settings")
          .select("latitude")
          .eq("location_id", current.id)
          .maybeSingle()
          // When it cannot be read, no hint to set a position they may have set.
          .then((r) => r.error !== null || r.data?.latitude != null)
      : Promise.resolve(true),
  ]);
  // Beside a rota that did load: the page stays, and says that "No data" may be wrong.
  const figuresFailed = !pmsRead || !mealsRead || !weatherRead;
  const pmsRows = pmsRead ?? [];
  const meals = mealsRead ?? new Map<string, never>();
  const weatherRows = weatherRead ?? [];
  const now = nowMs();
  const tagsOf = new Map<string, string[]>();
  for (const m of tagMemberRows.data ?? [])
    tagsOf.set(m.membership_id, [...(tagsOf.get(m.membership_id) ?? []), m.tag_id]);
  const { manager, days, people: allPeople, shifts: allWeekShifts, openShifts: allOpen } = data;
  // "Guests expected" row: per meal and the week's events. Shown to planners, or when there is
  // something to show; missing figures read "No data".
  const inhouse = new Map(pmsRows.map((r) => [r.day, r.inhouse_guests]));
  const guestDays = Object.fromEntries(
    days.map((d) => [d, mealGuests(inhouse.get(addDays(d, -1)), meals.get(d))]),
  );
  const guestEvents = eventsByDay(eventRows, days);
  const guestsRow =
    manager ||
    Object.keys(guestEvents).length > 0 ||
    Object.values(guestDays).some(
      (g) => g.breakfast !== null || g.lunch !== null || g.dinner !== null,
    )
      ? {
          days: guestDays,
          events: guestEvents,
          weekDinners: weekDinners(Object.values(guestDays)),
          limited: limited
            ? { note: t("departmentLimits.guests"), cell: t("departmentLimits.notShown") }
            : undefined,
        }
      : undefined;
  // Met Office weather by day; the credit shows whenever any day has weather.
  const weatherDays = Object.fromEntries(
    days.flatMap((d) => {
      const w = dayWeather(weatherRows, d);
      return w ? [[d, w]] : [];
    }),
  );
  const twx = await getTranslations("weather");
  const weatherProp = {
    days: weatherDays,
    note:
      Object.keys(weatherDays).length > 0 ? (
        twx("credit")
      ) : !sitePosition ? (
        <Link href={`${base}/clocking`} className="text-primary hover:underline">
          {twx("setPosition")}
        </Link>
      ) : (
        twx("noData")
      ),
  };
  /** Who can be given work: not somebody who left and still has shifts here. */
  const pickable = allPeople.filter((p) => !p.gone);
  // View options (all in the URL so they can be shared and printed).
  const view = sp.view === "day" ? "day" : "week";
  const group =
    sp.group === "department" ||
    sp.group === "stacked" ||
    sp.group === "role" ||
    sp.group === "shiftGroup"
      ? sp.group
      : // Grouped by department unless the address says otherwise (FINAL-rota board).
        sp.group === "staff"
        ? "staff"
        : "department";
  const deptSel = parseDeptFilter(
    sp.dept,
    // A department whose shifts are hidden from this person is not a filter: never "0 people".
    data.departments.filter((d) => canOpenDepartment(ws, { id: d.id, location_id: current.id })),
  );
  const deptFilter = deptSel.param;
  const selectedDay =
    typeof sp.day === "string" && days.includes(sp.day)
      ? sp.day
      : days.includes(today)
        ? today
        : days[0];
  const inDept = (s: { department_id: string | null }) => matchesDept(deptSel, s.department_id);
  const shifts = allWeekShifts.filter(inDept);
  const openShifts = allOpen.filter(inDept);
  const daySort: DaySort = (DAY_SORTS as readonly string[]).includes(String(sp.dsort))
    ? (sp.dsort as DaySort)
    : "start";
  const sort: RotaSort = sp.sort === "hours" || sp.sort === "start" ? sp.sort : "name";
  const shiftHours = (x: (typeof shifts)[number]) =>
    workedHours({ startsAt: x.starts_at, endsAt: x.ends_at, breakMinutes: x.break_minutes });
  const filteredPeople = deptSel.all
    ? allPeople
    : allPeople.filter(
        (p) =>
          shifts.some((s) => s.membership_id === p.membershipId) ||
          memberInDept(deptSel, data.memberDepts.get(p.membershipId)),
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
  const link = (over: Record<string, string>) => {
    const q = new URLSearchParams({
      week: monday,
      view,
      day: selectedDay,
      dept: deptFilter,
      group,
      sort,
      dsort: daySort,
      ...over,
    });
    return `${base}?${q.toString()}`;
  };
  const name = new Map(allPeople.map((p) => [p.membershipId, p.name]));
  const dept = new Map(data.departments.map((d) => [d.id, d.name]));
  const warningsByShift = new Map<string, RotaWarning[]>();
  const warningsByPerson = new Map<string, RotaWarning[]>();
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
        (a.weekday === null || a.weekday === dow(day)) &&
        (!a.starts_on || a.starts_on <= day) &&
        (!a.ends_on || day <= a.ends_on),
    );
  const warnText = (w: RotaWarning) =>
    tk(w.kind, { value: w.value ?? 0, detail: "detail" in w ? (w.detail ?? "") : "" });
  const contracted = new Map(data.settings.map((p) => [p.membership_id, p.contracted_hours]));
  // For the shift form: who is already working, on leave or unavailable each day.
  const dayStatus: Record<string, Record<string, string>> = {};
  if (manager) {
    for (const d of days) {
      const notes: Record<string, string> = {};
      for (const p of pickable) {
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
    const free = pickable.filter(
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

  // ---- The rota board (week view) ----
  const te = await getTranslations("staff.employmentTypes");
  const dayLabel = (d: string) => `${tw(String(dow(d)))} ${formatDate(d).slice(0, 5)}`;
  const personDept = (id: string) => {
    const assigned = data.memberDepts.get(id)?.[0];
    if (assigned) return assigned;
    const counts = new Map<string, number>();
    for (const x of shifts.filter((x) => x.membership_id === id))
      counts.set(x.department_id ?? "none", (counts.get(x.department_id ?? "none") ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "none";
  };
  // Hours needed each day from the staffing levels (headcount × length).
  const minutes = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
  const targetHours = Object.fromEntries(
    days.map((d) => [
      d,
      data.requirements
        .filter((r) => r.weekday === dow(d) && matchesDept(deptSel, r.department_id))
        .reduce((n, r) => {
          const span = (minutes(r.end_time) - minutes(r.start_time) + 1440) % 1440 || 1440;
          return n + (r.headcount * span) / 60;
        }, 0),
    ]),
  );
  const unavailableText: Record<string, string> = {};
  if (manager)
    for (const p of people)
      for (const d of days) {
        const blocks = unavailable(p.membershipId, d);
        if (blocks.length)
          unavailableText[`${p.membershipId}|${d}`] = blocks
            .map((b) =>
              b.start_time
                ? `${t("notAvailable")} ${b.start_time.slice(0, 5)}–${b.end_time?.slice(0, 5)}`
                : t("notAvailableAllDay"),
            )
            .join(", ");
      }
  const shiftWarnings: Record<string, string[]> = {};
  const personWarnings: Record<string, string[]> = {};
  for (const [id, list] of warningsByShift) shiftWarnings[id] = list.map(warnText);
  for (const [id, list] of warningsByPerson)
    personWarnings[id] = list.filter((w) => !w.shiftId).map(warnText);
  const openShiftExtras: Record<string, React.ReactNode> = {};
  for (const s of openShifts) {
    openShiftExtras[s.id] = manager ? (
      <AssignOpenShift orgSlug={slug} shiftId={s.id} {...assignOptions(s)} labels={assignLabels} />
    ) : s.status === "published" ? (
      myClaims.has(s.id) ? (
        <span className="text-muted-foreground text-xs">{t("requested")}</span>
      ) : (
        <ActionForm action={claimShift}>
          <input type="hidden" name="orgSlug" value={slug} />
          <input type="hidden" name="shiftId" value={s.id} />
          <SubmitButton size="sm" variant="secondary" className="h-11 w-full text-xs sm:h-8">
            {t("claim")}
          </SubmitButton>
        </ActionForm>
      )
    ) : null;
  }
  const coverCells = data.cover.length
    ? Object.fromEntries(
        days.map((d) => [
          d,
          <div key={d} className="flex flex-col gap-1">
            {(coverByDay.get(d) ?? []).map((c) => {
              const short = c.scheduled < c.requirement.headcount;
              return (
                <div
                  key={c.requirement.id}
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[11px]",
                    short ? "bg-danger/12 text-danger" : "bg-success/12 text-success",
                  )}
                  title={t("cover.detail", {
                    scheduled: c.scheduled,
                    needed: c.requirement.headcount,
                    open: c.open,
                  })}
                >
                  <span className="font-semibold tabular-nums">
                    {c.requirement.startTime.slice(0, 5)}–{c.requirement.endTime.slice(0, 5)}
                  </span>{" "}
                  {t("cover.line", {
                    scheduled: c.scheduled,
                    needed: c.requirement.headcount,
                    who:
                      c.requirement.roleLabel ??
                      (c.requirement.departmentId
                        ? (dept.get(c.requirement.departmentId) ?? "")
                        : t("cover.everyone")),
                  })}
                </div>
              );
            })}
          </div>,
        ]),
      )
    : undefined;
  // min-h-6: at least 24px tall to tap (WCAG 2.5.8).
  const toolLink =
    "text-primary flex min-h-6 items-center gap-2 text-xs font-semibold hover:underline";
  const boardPerson = (p: { membershipId: string; name: string; gone?: boolean }): BoardPerson => {
    const profile = data.profiles.get(p.membershipId);
    const self = p.membershipId === ws.membershipId;
    return {
      membershipId: p.membershipId,
      name: p.name,
      // Staff see names only: no colleague's hours, contract or details.
      role: manager ? (profile?.jobTitle ?? null) : null,
      contracted: manager || self ? Number(contracted.get(p.membershipId) ?? 0) || null : null,
      employmentType: manager ? (profile?.employmentType ?? null) : null,
      isSelf: self,
      gone: p.gone,
      group: personDept(p.membershipId),
      tagIds: manager ? (tagsOf.get(p.membershipId) ?? []) : [],
      defaultDepartment:
        (data.memberDepts.get(p.membershipId) ?? []).find((x) =>
          data.plannable.some((dp) => dp.id === x),
        ) ?? (data.scope.all ? null : (data.plannable[0]?.id ?? null)),
    };
  };
  const boardProps: RotaBoardProps = {
    orgSlug: slug,
    locationId: current.id,
    week: monday,
    today,
    days: days.map((d) => ({
      date: d,
      label: dayLabel(d),
      long: `${tw(String(dow(d)))} ${formatDate(d)}`,
      short: `${tw(String(dow(d)))} ${Number(d.slice(8, 10))}`,
    })),
    people: people.map(boardPerson),
    others: manager
      ? data.team
          .filter((m) => !people.some((p) => p.membershipId === m.membershipId))
          .map(boardPerson)
      : [],
    shifts: [...shifts].map((s) => ({
      id: s.id,
      membershipId: s.membership_id,
      departmentId: s.department_id,
      startsAt: s.starts_at,
      endsAt: s.ends_at,
      breakMinutes: s.break_minutes,
      breakStart: s.break_start,
      roleLabel: s.role_label,
      notes: s.notes,
      isTraining: s.is_training,
      requiredSkillId: s.required_skill_id,
      status: s.status === "published" ? "published" : "draft",
      changed: s.status === "published" && s.changed_since_publish,
    })),
    daysOff: [...data.daysOff],
    leave: data.leave
      .filter((l) => manager || l.membership_id === ws.membershipId || l.status === "approved")
      .map((l) => ({
        id: l.id,
        membershipId: l.membership_id,
        from: l.starts_on,
        to: l.ends_on,
        label: l.type_name ?? tlk(l.kind as never),
        approved: l.status === "approved",
      })),
    unavailable: unavailableText,
    departments: data.departments,
    plannable: data.plannable,
    requireDepartment: !data.scope.all,
    leaveTypes: data.leaveTypes,
    templates: data.templates,
    bankHolidays: Object.fromEntries(data.bankHolidays),
    targetHours: manager ? targetHours : {},
    shiftWarnings: manager ? shiftWarnings : {},
    personWarnings: manager ? personWarnings : {},
    group,
    tags: manager ? (tagRows.data ?? []) : [],
    locked: calendar.locked,
    canLock: manager && can(ws, "rota.lock"),
    dayInfo: Object.fromEntries(
      Object.entries(calendar.days).map(([d, info]) => [
        d,
        { ...info, hours: info.hours === "closed" ? t("board.closed") : info.hours },
      ]),
    ),
    bands: calendar.bands,
    hoursBudget: manager ? calendar.hoursBudget : null,
    budgetLimited: limited ? t("departmentLimits.wholeProperty") : undefined,
    weekPlanHref: manager ? `${base}/week-plan?week=${monday}` : null,
    manager,
    shiftHref: `${base}/shifts`,
    employmentLabels: {
      full_time: te("full_time"),
      part_time: te("part_time"),
      casual: te("casual"),
      agency: te("agency"),
      apprentice: te("apprentice"),
      none: t("board.noType"),
    },
    coverCells,
    openShiftExtras,
    guests: guestsRow,
    weather: weatherProp,
    dayHeaderExtras: pmsRows.some((r) => days.includes(r.day))
      ? Object.fromEntries(
          pmsRows
            .filter((r) => days.includes(r.day))
            .map((r) => [
              r.day,
              <PmsDayLine key={r.day} figures={r} practice={r.source === "practice"} now={now} />,
            ]),
        )
      : undefined,
    publish: manager
      ? {
          drafts: data.drafts,
          changed: data.changed,
          removed: data.removals,
          published: data.published,
        }
      : undefined,
    statsExtra: manager ? (
      <LabourCost
        ws={ws}
        locationId={current.id}
        days={days}
        dayLabels={days.map(dayLabel)}
        returnTo={`${base}?week=${monday}`}
        budgetPence={calendar.costBudgetPence}
      />
    ) : undefined,
    tools: manager ? (
      <nav aria-label={t("tools.title")} className="rota-tools">
        <span className="text-xs font-semibold">{t("tools.title")}</span>
        <Link href={`${base}/planning`} className={toolLink}>
          <Settings2 className="size-3.5" aria-hidden />
          {t("tools.planning")}
        </Link>
        <Link href={`${base}/week-plan?week=${monday}`} className={toolLink}>
          <ClipboardList className="size-3.5" aria-hidden />
          {t("tools.weekPlan")}
        </Link>
        {can(ws, "takings.manage") && workspaceCovers(ws, "whole_property", current.id) ? (
          <Link href={`${base}/takings?week=${monday}`} className={toolLink}>
            <PoundSterling className="size-3.5" aria-hidden />
            {t("tools.takings")}
          </Link>
        ) : null}
        <Link href={`${base}/history?week=${monday}`} className={toolLink}>
          <History className="size-3.5" aria-hidden />
          {t("board.history.open")}
        </Link>
        <Link href={`${base}/notice`} className={toolLink}>
          <Timer className="size-3.5" aria-hidden />
          {t("tools.notice")}
        </Link>
        <Link href={`${base}/leave`} className={toolLink}>
          <CalendarOff className="size-3.5" aria-hidden />
          {t("tools.leave")}
        </Link>
        <Link href={`${base}/people`} className={toolLink}>
          <Users className="size-3.5" aria-hidden />
          {t("people.open")}
        </Link>
        {ws.enabledModules.has("time_attendance") && can(ws, "time.manage") ? (
          <Link href={`${base}/timesheets?week=${monday}`} className={toolLink}>
            <Timer className="size-3.5" aria-hidden />
            {t("tools.timesheets")}
          </Link>
        ) : null}
      </nav>
    ) : undefined,
  };

  // ---- The page head (FINAL-rota board): title, week line, buttons, More menu, pills ----
  const tv = await getTranslations("rota.view");
  const tbs = await getTranslations("rota.board");
  // "Busy days this week" note (FINAL-rota board), from the week's real figures only.
  const fmt = await getFormatter();
  const busy =
    manager && guestsRow
      ? busyDays({
          days,
          guests: guestDays,
          events: guestEvents,
          shifts: allWeekShifts.map((x) => ({
            membershipId: x.membership_id,
            departmentId: x.department_id,
            startsAt: x.starts_at,
            endsAt: x.ends_at,
          })),
          // Only departments this manager plans, so the staffing line never names another one.
          departments: data.plannable,
        })
      : null;
  const weekday = (d: string) =>
    fmt.dateTime(new Date(`${d}T12:00:00Z`), { weekday: "long", timeZone: "UTC" });
  const busyText = busy
    ? [
        `${fmt.list(
          busy.days.map((b) => {
            const day = weekday(b.date);
            if (b.dinners !== null && b.events.length)
              return tbs("busy.dayBoth", {
                day,
                n: b.dinners,
                events: fmt.list(b.events.map((e) => tbs("busy.eventShort", { name: e.name }))),
              });
            if (b.dinners !== null) return tbs("busy.dayDinners", { day, n: b.dinners });
            return tbs("busy.dayEvents", {
              day,
              events: fmt.list(
                b.events.map((e) => tbs("busy.event", { name: e.name, guests: e.guests })),
              ),
            });
          }),
        )}.`,
        busy.staffing
          ? tbs("busy.staffing", {
              department: busy.staffing.department,
              people: busy.staffing.people,
              day: weekday(busy.staffing.date),
            })
          : null,
      ]
        .filter(Boolean)
        .join(" ")
    : null;
  const state = manager
    ? weekState({
        drafts: data.drafts,
        changed: data.changed,
        removed: data.removals,
        published: data.published,
      })
    : null;
  // The status is its own piece of text, so it can be found and read on its own.
  const statusText = state && state !== "empty" ? tbs(`state.${state}`) : null;
  const headLine = (
    <>
      {rotaHeadLine({
        week: tv("weekLine", { date: formatDate(days[0]) }),
        site: current.name,
        status: null,
      })}
      {statusText ? (
        <>
          {" · "}
          <span>{statusText}</span>
        </>
      ) : null}
    </>
  );
  const printHref = `${base}/print?${new URLSearchParams({ week: monday, dept: deptFilter, group: group === "department" ? "department" : "staff" }).toString()}`;
  const tvs = await getTranslations("rota.views");
  const viewLabels = {
    label: tvs("label"),
    day: tvs("day"),
    week: tvs("week"),
    fortnight: tvs("fortnight"),
    dates: tvs("dates"),
    from: tvs("from"),
    to: tvs("to"),
    show: tvs("show"),
  };
  const nav = (
    <>
      <ViewPicker
        current={view}
        hrefs={{
          day: link({ view: "day" }),
          week: link({ view: "week" }),
          fortnight: `${base}/range?${new URLSearchParams({ start: monday, span: "fortnight", dept: deptFilter }).toString()}`,
        }}
        dates={{
          start: monday,
          end: addDays(monday, 6),
          action: `${base}/range`,
          dept: deptFilter,
        }}
        labels={viewLabels}
      />
      <RotaNav
        monday={monday}
        prevHref={link({ week: addDays(monday, -7), day: addDays(selectedDay, -7) })}
        nextHref={link({ week: addDays(monday, 7), day: addDays(selectedDay, 7) })}
        nowHref={
          monday === parseWeek(undefined, today)
            ? null
            : link({ week: parseWeek(undefined, today), day: today })
        }
        hereHref={link({})}
        day={view === "day" ? selectedDay : null}
      />
    </>
  );
  const more = (
    <RotaMoreLinks
      base={base}
      week={monday}
      view={view}
      day={selectedDay}
      dept={deptFilter}
      group={group}
      sort={sort}
      clockHref={
        ws.enabledModules.has("time_attendance") && can(ws, "time.clock")
          ? `/app/${slug}/clock`
          : null
      }
      downloads={
        manager
          ? {
              csv: `${base}/export?week=${monday}`,
              xlsx: `${base}/export?week=${monday}&format=xlsx`,
            }
          : null
      }
    />
  );
  const pills = (
    <DeptPills
      departments={manager ? data.plannable : data.departments}
      filter={deptSel}
      href={(dept) => link({ dept })}
    />
  );
  // Notices as small buttons beside the week line (owner, 15/12/2026).
  const tpms = await getTranslations("pms.dayLine");
  const practice = pmsRows.some((r) => r.source === "practice");
  const warningNotice =
    manager && data.warnings.length ? (
      <NoticeButton
        icon={TriangleAlert}
        label={tbs("notices.warnings", { count: data.warnings.length })}
        tone="danger"
      >
        <p className="text-sm font-semibold">
          {t("warningsTitle", { count: data.warnings.length })}
        </p>
        <p className="text-muted-foreground text-sm">{t("warningsBody")}</p>
      </NoticeButton>
    ) : null;
  const elsewhereNotice = data.hoursElsewhere ? (
    <NoticeButton icon={Info} label={t("hoursElsewhereLabel")} tone="info">
      <p className="text-sm">{t("hoursElsewhere")}</p>
    </NoticeButton>
  ) : null;
  const practiceNotice = practice ? (
    <NoticeButton icon={FlaskConical} label={tbs("notices.practice")} tone="warning">
      <p className="text-sm">{tpms("practiceNote")}</p>
    </NoticeButton>
  ) : null;
  const busyLabel = busy
    ? tbs("notices.busy", { days: busy.days.map((b) => tw(String(dow(b.date)))).join(", ") })
    : null;

  return (
    <div className="flex flex-col gap-6">
      {figuresFailed ? <LoadProblem part="weekFigures" /> : null}
      {data.awayFailed ? <Alert tone="warning">{t("visitorsAwayFailed")}</Alert> : null}
      {view === "day" ? (
        <>
          <RotaHead
            title={t("title")}
            line={headLine}
            actions={
              <>
                {nav}
                <PrintButton href={printHref} />
                <MoreMenu label={tv("more")}>{more}</MoreMenu>
              </>
            }
            departments={pills}
            notices={
              warningNotice || elsewhereNotice || practiceNotice ? (
                <>
                  {warningNotice}
                  {elsewhereNotice}
                  {practiceNotice}
                </>
              ) : undefined
            }
          />
          <DayStrip
            days={days}
            dayLabels={days.map((d) => `${tw(String(dow(d)))} ${formatDate(d).slice(0, 5)}`)}
            day={selectedDay}
            counts={Object.fromEntries(
              days.map((d) => [d, shifts.filter((x) => dayOf(x.starts_at) === d).length]),
            )}
            href={(d) => link({ day: d })}
          />
          {manager ? (
            <StaffingChart
              rows={hourlyStaffing(
                selectedDay,
                shifts
                  .filter((x) => x.membership_id && !x.is_training)
                  .map((x) => ({ startsAt: x.starts_at, endsAt: x.ends_at })),
                data.requirements
                  .filter((r) => matchesDept(deptSel, r.department_id))
                  .map((r) => ({
                    weekday: r.weekday,
                    startTime: r.start_time,
                    endTime: r.end_time,
                    headcount: r.headcount,
                  })),
              )}
            />
          ) : null}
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
            sort={daySort}
            sortHref={(x) => link({ dsort: x })}
            bands={manager ? data.bands : []}
            warnings={manager ? shiftWarnings : {}}
            drag={
              manager
                ? {
                    orgSlug: slug,
                    locationId: current.id,
                    week: monday,
                    locked: calendar.locked,
                    plannable: data.plannable.map((p) => p.id),
                    allDepartments: data.scope.all,
                    days: days.map((d) => ({
                      date: d,
                      label: `${tw(String(dow(d)))} ${formatDate(d).slice(0, 5)}`,
                    })),
                  }
                : undefined
            }
            agenda={
              <DayAgenda
                day={selectedDay}
                shifts={shifts.filter((x) => dayOf(x.starts_at) === selectedDay)}
                names={name}
                departments={data.departments}
                bands={manager ? data.bands : []}
                warnings={manager ? shiftWarnings : {}}
                dayStrip={days.map((d) => ({
                  date: d,
                  short: tw(String(dow(d))),
                  num: d.slice(8, 10),
                  href: link({ view: "day", day: d }),
                }))}
                shiftHref={manager ? (id) => `${base}/shifts/${id}?week=${monday}` : undefined}
                addHref={manager && !calendar.locked ? "#add-shift" : undefined}
                trainingLabel={t("training.badge")}
              />
            }
            rowAction={
              manager && !calendar.locked
                ? (r, track) => (
                    <RowAddShift
                      orgSlug={slug}
                      locationId={current.id}
                      week={monday}
                      day={selectedDay}
                      dayLabel={dayLabel(selectedDay)}
                      membershipId={r.membershipId!}
                      name={r.name}
                      fromHour={track.from}
                      toHour={track.to}
                      departmentId={r.shifts[0].department_id}
                      departments={data.plannable}
                      requireDepartment={!data.scope.all}
                      names={Object.fromEntries(name)}
                      days={boardProps.days}
                    />
                  )
                : undefined
            }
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
        </>
      ) : (
        <>
          <RotaBoard
            // A new property, week or department filter starts a fresh draft, so
            // unsaved changes can never be saved against the wrong week or site.
            key={`${current.id}|${monday}|${deptFilter}`}
            {...boardProps}
            head={{
              title: t("title"),
              line: headLine,
              nav,
              print: <PrintButton href={printHref} />,
              more,
              moreLabel: tv("more"),
              departments: pills,
              busy: busyText,
              busyLabel,
              busyDay: busy?.busiest,
              notices:
                warningNotice || elsewhereNotice || practiceNotice ? (
                  <>
                    {warningNotice}
                    {elsewhereNotice}
                    {practiceNotice}
                  </>
                ) : null,
            }}
          />
        </>
      )}

      {manager ? (
        <AddShiftPanel
          id="add-shift"
          label={t("addShift")}
          defaultOpen={allWeekShifts.length === 0}
          tucked={view === "week"}
        >
          <ShiftForm
            orgSlug={slug}
            locationId={current.id}
            days={days}
            people={pickable}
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
          tucked={view === "week"}
        />
      ) : null}

      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
