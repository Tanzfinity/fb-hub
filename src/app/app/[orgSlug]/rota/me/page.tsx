import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, isoToLondonLocal, londonToday, nowMs } from "@/core/time";
import {
  addAvailability,
  cancelLeave,
  removeAvailability,
  requestLeave,
} from "@/modules/rota/actions";
import { weekBounds } from "@/modules/rota/week";
import { leaveBalance, leaveYear } from "@/modules/rota/planning";
import { offerShift, takeShift, withdrawOffer } from "@/modules/rota/planning-actions";
import { listTeam } from "@/core/people";
import { paidMinutes } from "@/modules/time/attendance";
import { PinForm } from "@/modules/time/components/pin-form";
import { workedHours } from "@/modules/rota/working-time";
import { asAnnounced, mineOrAnnouncedMine } from "@/modules/rota/announced";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota");
  return { title: t("myShifts") };
}

const hhmm = (iso: string) => isoToLondonLocal(iso).slice(11, 16);
const STATUS_TONE = {
  pending: "warning",
  approved: "success",
  declined: "danger",
  cancelled: "neutral",
} as const;

/** The person's own published shifts, leave requests, availability and claims. */
export default async function MyShiftsPage({ params }: PageProps<"/app/[orgSlug]/rota/me">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  const t = await getTranslations("rota");
  const tw = await getTranslations("rota.weekdays");
  const supabase = await createClient();
  const org = ws.organisation.id;
  const today = londonToday();
  const from = weekBounds(today).startIso;
  const slug = ws.organisation.slug;

  const { data: settingsRow } = await supabase
    .from("rota_settings")
    .select("leave_year_start_month, default_leave_days, leave_day_hours")
    .eq("organisation_id", org)
    .maybeSingle();
  const startMonth = settingsRow?.leave_year_start_month ?? 1;
  const year = leaveYear(today, startMonth);
  const timeOn = ws.enabledModules.has("time_attendance") && can(ws, "time.clock");
  const [
    shifts,
    leave,
    availability,
    claims,
    locations,
    swaps,
    mine,
    yearLeave,
    team,
    leaveTypes,
    myTime,
    pinStatus,
    removed,
    blackouts,
  ] = await Promise.all([
    supabase
      .from("shifts")
      .select(
        "id, location_id, membership_id, starts_at, ends_at, break_minutes, role_label, notes, is_training, changed_since_publish, published_version, previous_version, published_at",
      )
      .eq("organisation_id", org)
      .or(mineOrAnnouncedMine(ws.membershipId))
      .eq("status", "published")
      .gte("ends_at", from)
      .order("starts_at")
      .limit(60),
    supabase
      .from("leave_requests")
      .select(
        "id, kind, leave_type_id, recorded_by, starts_on, ends_on, status, note, decision_note",
      )
      .eq("organisation_id", org)
      .eq("membership_id", ws.membershipId)
      .gte("ends_on", addDays(today, -60))
      .order("starts_on", { ascending: false }),
    supabase
      .from("availability")
      .select("id, weekday, start_time, end_time, note, status, starts_on, ends_on, decision_note")
      .eq("organisation_id", org)
      .eq("membership_id", ws.membershipId)
      .or(`ends_on.is.null,ends_on.gte.${today}`)
      .order("weekday"),
    supabase
      .from("shift_claims")
      .select("id, status, shift_id, created_at")
      .eq("organisation_id", org)
      .eq("membership_id", ws.membershipId)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase.from("locations").select("id, name").eq("organisation_id", org),
    supabase
      .from("shift_swaps")
      .select(
        "id, shift_id, from_membership_id, to_membership_id, taker_membership_id, return_shift_id, status, note, created_at",
      )
      .eq("organisation_id", org)
      .in("status", ["offered", "accepted"])
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("rota_people")
      .select("leave_days")
      .eq("membership_id", ws.membershipId)
      .maybeSingle(),
    supabase
      .from("leave_requests")
      .select("kind, status, starts_on, ends_on, start_time, end_time")
      .eq("organisation_id", org)
      .eq("membership_id", ws.membershipId)
      .eq("kind", "annual_leave")
      .lte("starts_on", year.to)
      .gte("ends_on", year.from),
    listTeam(ws),
    supabase
      .from("leave_types")
      .select(
        "id, name, system_key, staff_can_request, archived_at, reason_required, reason_prompt",
      )
      .eq("organisation_id", org)
      .order("sort_order")
      .order("name"),
    timeOn
      ? supabase
          .from("time_entries")
          .select(
            "id, membership_id, shift_id, clock_in_at, clock_out_at, break_minutes_override, in_outside, out_outside, in_distance_m, status",
          )
          .eq("organisation_id", org)
          .eq("membership_id", ws.membershipId)
          .gte("clock_in_at", new Date(nowMs() - 14 * 864e5).toISOString())
          .order("clock_in_at", { ascending: false })
      : Promise.resolve({ data: [] as never[] }),
    timeOn
      ? supabase.rpc("clock_status", {
          p_org: org,
          p_location: [...ws.assignedLocationIds][0] ?? "00000000-0000-0000-0000-000000000000",
        })
      : Promise.resolve({ data: null }),
    // Shifts of mine removed at a publication (RLS: only announced removals of my own shifts).
    supabase
      .from("shift_history")
      .select("id, before, shift_starts_at, announced_at")
      .eq("organisation_id", org)
      .eq("action", "cancelled")
      .not("announced_at", "is", null)
      .gte("shift_starts_at", new Date(nowMs() - 864e5).toISOString())
      .order("announced_at", { ascending: false })
      .limit(10),
    // Blackout dates at my properties (RLS: everyone at the property sees them).
    supabase
      .from("rota_events")
      .select("id, location_id, name, starts_on, ends_on")
      .eq("organisation_id", org)
      .eq("kind", "blackout")
      .gte("ends_on", today)
      .order("starts_on")
      .limit(10),
  ]);
  const timeIds = (myTime.data ?? []).map((e) => e.id);
  const { data: myBreaks } = timeIds.length
    ? await supabase
        .from("time_breaks")
        .select("entry_id, started_at, ended_at")
        .in("entry_id", timeIds)
    : { data: [] as { entry_id: string; started_at: string; ended_at: string | null }[] };
  const breakList = (myBreaks ?? []).map((b) => ({
    entryId: b.entry_id,
    startedAt: b.started_at,
    endedAt: b.ended_at,
  }));
  const hasPin = Boolean((pinStatus.data as { has_pin?: boolean } | null)?.has_pin);
  const swapShiftIds = [...new Set((swaps.data ?? []).map((w) => w.shift_id))];
  const { data: swapShifts } = swapShiftIds.length
    ? await supabase
        .from("shifts")
        .select("id, location_id, starts_at, ends_at")
        .in("id", swapShiftIds)
    : { data: [] as { id: string; location_id: string; starts_at: string; ends_at: string }[] };
  const shiftById = new Map((swapShifts ?? []).map((x) => [x.id, x]));
  const who = new Map(team.map((m) => [m.membershipId, m.name]));
  const openSwapFor = new Map(
    (swaps.data ?? [])
      .filter((w) => w.from_membership_id === ws.membershipId)
      .map((w) => [w.shift_id, w]),
  );
  const forMe = (swaps.data ?? []).filter(
    (w) =>
      w.status === "offered" &&
      w.from_membership_id !== ws.membershipId &&
      (w.to_membership_id === null || w.to_membership_id === ws.membershipId) &&
      shiftById.has(w.shift_id),
  );
  const typeRows = leaveTypes.data ?? [];
  const typeName = new Map(typeRows.map((x) => [x.id, x.name]));
  const requestable = typeRows.filter((x) => x.staff_can_request && !x.archived_at);
  const entitlement = Number(mine.data?.leave_days ?? settingsRow?.default_leave_days ?? 28);
  const balance = leaveBalance({
    today,
    startMonth,
    entitlement,
    dayHours: Number(settingsRow?.leave_day_hours ?? 8),
    requests: (yearLeave.data ?? []).map((l) => ({
      kind: l.kind,
      status: l.status,
      startsOn: l.starts_on,
      endsOn: l.ends_on,
      startTime: l.start_time,
      endTime: l.end_time,
    })),
  });
  const colleagues = team
    .filter((m) => m.membershipId !== ws.membershipId)
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  const when = (x: { starts_at: string; ends_at: string }) => {
    const d = isoToLondonLocal(x.starts_at).slice(0, 10);
    return `${tw(String(((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1))} ${formatDate(d).slice(0, 5)} ${hhmm(x.starts_at)}–${hhmm(x.ends_at)}`;
  };
  const place = new Map((locations.data ?? []).map((l) => [l.id, l.name]));
  const nowIso = new Date(nowMs()).toISOString();
  // Only what has been announced: unpublished changes stay with the manager.
  const announced = (shifts.data ?? [])
    .map(asAnnounced)
    .filter((s) => s.membership_id === ws.membershipId);
  const upcoming = announced.filter((s) => s.ends_at >= nowIso);
  // Changed at a publication in the last fortnight (the version before is kept).
  const changedRecently = upcoming.filter(
    (s) =>
      s.previous_version &&
      s.published_at &&
      new Date(s.published_at).getTime() > nowMs() - 14 * 864e5,
  );
  const dow = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("myShifts")}
        back={{ href: `/app/${slug}/rota`, label: t("backToRota") }}
      />

      {changedRecently.length || (removed.data ?? []).length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("me.changesTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2 text-sm">
              {changedRecently.map((s) => {
                const was = s.previous_version as { starts_at?: string; ends_at?: string } | null;
                return (
                  <li key={s.id} className="flex flex-wrap items-baseline gap-2">
                    <Badge tone="warning">{t("me.changed")}</Badge>
                    <span className="font-semibold">{when(s)}</span>
                    {was?.starts_at && was.ends_at ? (
                      <span className="text-muted-foreground">
                        {t("me.was", {
                          when: when({
                            starts_at: new Date(was.starts_at).toISOString(),
                            ends_at: new Date(was.ends_at).toISOString(),
                          }),
                        })}
                      </span>
                    ) : null}
                  </li>
                );
              })}
              {(removed.data ?? []).map((h) => {
                const b = h.before as { starts_at?: string; ends_at?: string } | null;
                return (
                  <li key={h.id} className="flex flex-wrap items-baseline gap-2">
                    <Badge tone="danger">{t("me.removed")}</Badge>
                    <span className="font-semibold line-through">
                      {b?.starts_at && b.ends_at
                        ? when({
                            starts_at: new Date(b.starts_at).toISOString(),
                            ends_at: new Date(b.ends_at).toISOString(),
                          })
                        : formatDate(isoToLondonLocal(h.shift_starts_at).slice(0, 10))}
                    </span>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("me.upcoming")}</CardTitle>
        </CardHeader>
        <CardContent>
          {upcoming.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("me.noShifts")}</p>
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {upcoming.map((s) => {
                const day = isoToLondonLocal(s.starts_at).slice(0, 10);
                const hours = workedHours({
                  startsAt: s.starts_at,
                  endsAt: s.ends_at,
                  breakMinutes: s.break_minutes,
                });
                return (
                  <li key={s.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-3">
                    <span className="w-32 font-semibold">
                      {tw(String(dow(day)))} {formatDate(day).slice(0, 5)}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {hhmm(s.starts_at)}–{hhmm(s.ends_at)}
                    </span>
                    <span className="text-muted-foreground text-sm">
                      {[
                        place.get(s.location_id),
                        s.role_label,
                        t("me.shiftHours", { n: Math.round(hours * 10) / 10, b: s.break_minutes }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {s.is_training ? <Badge tone="info">{t("training.badge")}</Badge> : null}
                    {s.notes ? <span className="w-full text-sm">{s.notes}</span> : null}
                    {openSwapFor.has(s.id) ? (
                      <span className="flex w-full flex-wrap items-center gap-2 text-sm">
                        <Badge tone="warning">
                          {openSwapFor.get(s.id)!.status === "accepted"
                            ? t("swap.waitingApproval", {
                                name:
                                  who.get(openSwapFor.get(s.id)!.taker_membership_id ?? "") ?? "",
                              })
                            : t("swap.offeredBadge")}
                        </Badge>
                        <ActionForm action={withdrawOffer}>
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="swapId" value={openSwapFor.get(s.id)!.id} />
                          <SubmitButton size="sm" variant="ghost">
                            {t("swap.withdraw")}
                          </SubmitButton>
                        </ActionForm>
                      </span>
                    ) : s.starts_at > nowIso ? (
                      <details className="w-full">
                        <summary className="text-primary cursor-pointer text-sm font-semibold">
                          {t("swap.offer")}
                        </summary>
                        <ActionForm action={offerShift} className="mt-3 grid gap-3 sm:grid-cols-2">
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="shiftId" value={s.id} />
                          <div className="flex flex-col gap-2">
                            <Label htmlFor={`offer-to-${s.id}`}>{t("swap.to")}</Label>
                            <Select id={`offer-to-${s.id}`} name="toMembershipId" defaultValue="">
                              <option value="">{t("swap.anyone")}</option>
                              {colleagues
                                .filter((c) => c.locationIds.includes(s.location_id))
                                .map((c) => (
                                  <option key={c.membershipId} value={c.membershipId}>
                                    {c.name}
                                  </option>
                                ))}
                            </Select>
                          </div>
                          <div className="flex flex-col gap-2">
                            <Label htmlFor={`offer-note-${s.id}`}>{t("swap.note")}</Label>
                            <Input id={`offer-note-${s.id}`} name="note" maxLength={200} />
                          </div>
                          <SubmitButton size="sm" className="sm:justify-self-start">
                            {t("swap.send")}
                          </SubmitButton>
                        </ActionForm>
                      </details>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {timeOn ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("time.title")}</CardTitle>
            <CardDescription>{t("time.hint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            {(myTime.data ?? []).length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("time.none")}</p>
            ) : (
              <ul className="divide-border flex flex-col divide-y">
                {(myTime.data ?? []).map((e) => {
                  const entry = {
                    id: e.id,
                    membershipId: e.membership_id,
                    shiftId: e.shift_id,
                    clockInAt: e.clock_in_at,
                    clockOutAt: e.clock_out_at,
                    breakMinutesOverride: e.break_minutes_override,
                    inOutside: e.in_outside,
                    outOutside: e.out_outside,
                    inDistanceM: e.in_distance_m,
                    status: e.status,
                  };
                  const paid = paidMinutes(entry, breakList, nowIso);
                  return (
                    <li
                      key={e.id}
                      className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm"
                    >
                      <span className="w-24 font-semibold">
                        {formatDate(isoToLondonLocal(e.clock_in_at).slice(0, 10)).slice(0, 5)}
                      </span>
                      <span className="tabular-nums">
                        {hhmm(e.clock_in_at)}–
                        {e.clock_out_at ? hhmm(e.clock_out_at) : t("time.stillIn")}
                      </span>
                      <span className="text-muted-foreground">
                        {t("time.paid", { h: Math.floor(paid / 60), m: paid % 60 })}
                      </span>
                      <Badge
                        tone={e.status === "approved" ? "success" : "neutral"}
                        className="ml-auto"
                      >
                        {t(`time.status.${e.status}`)}
                      </Badge>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="border-border border-t pt-4">
              <h3 className="mb-2 text-sm font-semibold">{t("time.pinTitle")}</h3>
              <PinForm orgSlug={slug} hasPin={hasPin} />
            </div>
          </CardContent>
        </Card>
      ) : null}

      {forMe.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("swap.forYou")}</CardTitle>
            <CardDescription>{t("swap.forYouHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {forMe.map((w) => {
                const sh = shiftById.get(w.shift_id)!;
                return (
                  <li key={w.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
                    <div>
                      <p className="font-semibold tabular-nums">{when(sh)}</p>
                      <p className="text-muted-foreground text-sm">
                        {[
                          who.get(w.from_membership_id) ?? t("someone"),
                          place.get(sh.location_id),
                          w.note,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <ActionForm action={takeShift} className="flex-row flex-wrap items-end gap-3">
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="swapId" value={w.id} />
                      <div className="flex min-w-56 flex-1 flex-col gap-1">
                        <Label htmlFor={`give-${w.id}`}>{t("swap.giveBack")}</Label>
                        <Select id={`give-${w.id}`} name="returnShiftId" defaultValue="">
                          <option value="">{t("swap.giveNothing")}</option>
                          {upcoming
                            .filter((u) => u.starts_at > nowIso && !openSwapFor.has(u.id))
                            .map((u) => (
                              <option key={u.id} value={u.id}>
                                {when(u)}
                              </option>
                            ))}
                        </Select>
                      </div>
                      <SubmitButton size="sm">{t("swap.take")}</SubmitButton>
                    </ActionForm>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {(claims.data ?? []).length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("me.claims")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {(claims.data ?? []).map((c) => (
              <p key={c.id} className="flex items-center justify-between gap-2 text-sm">
                <span>{t("me.claimMade", { date: formatDate(c.created_at.slice(0, 10)) })}</span>
                <Badge tone={STATUS_TONE[c.status as keyof typeof STATUS_TONE] ?? "neutral"}>
                  {t(`status.${c.status}`)}
                </Badge>
              </p>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("me.leave")}</CardTitle>
          <CardDescription>{t("me.leaveHint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <dl className="grid grid-cols-3 gap-3 text-center">
            {(
              [
                ["left", balance.left],
                ["booked", balance.booked],
                ["pending", balance.pending],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="bg-surface-muted rounded-md p-3">
                <dt className="text-muted-foreground text-xs">{t(`balance.${k}`)}</dt>
                <dd className="text-2xl font-bold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-muted-foreground -mt-3 text-xs">
            {t("balance.hint", {
              entitlement: balance.entitlement,
              from: formatDate(balance.from),
              to: formatDate(balance.to),
            })}
          </p>
          {(blackouts.data ?? []).length ? (
            <Alert tone="warning" title={t("me.blackoutsTitle")}>
              <p className="text-muted-foreground text-xs">{t("me.blackoutsHint")}</p>
              <ul className="mt-2 flex flex-col gap-1">
                {(blackouts.data ?? []).map((b) => (
                  <li key={b.id}>
                    {b.name} ·{" "}
                    {b.starts_on === b.ends_on
                      ? formatDate(b.starts_on)
                      : `${formatDate(b.starts_on)} – ${formatDate(b.ends_on)}`}
                    {locations.data && locations.data.length > 1
                      ? ` · ${place.get(b.location_id) ?? ""}`
                      : ""}
                  </li>
                ))}
              </ul>
            </Alert>
          ) : null}
          <ActionForm action={requestLeave} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="orgSlug" value={slug} />
            <div className="flex flex-col gap-2">
              <Label htmlFor="leave-kind">{t("me.kind")}</Label>
              <Select
                id="leave-kind"
                name="typeId"
                required
                defaultValue={
                  (requestable.find((k) => k.system_key === "holiday") ?? requestable[0])?.id ?? ""
                }
                aria-describedby="leave-kind-hint"
              >
                {requestable.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.reason_required ? t("me.needsReason", { name: k.name }) : k.name}
                  </option>
                ))}
              </Select>
              <p id="leave-kind-hint" className="text-muted-foreground text-xs">
                {t("me.kindHint")}
              </p>
            </div>
            <div className="hidden sm:block" />
            <div className="flex flex-col gap-2">
              <Label htmlFor="leave-from">{t("me.from")}</Label>
              <Input id="leave-from" name="startsOn" type="date" required min={today} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="leave-to">{t("me.to")}</Label>
              <Input id="leave-to" name="endsOn" type="date" required min={today} />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="leave-note">{t("me.note")}</Label>
              <Input
                id="leave-note"
                name="note"
                maxLength={300}
                aria-describedby="leave-note-hint"
              />
              <p id="leave-note-hint" className="text-muted-foreground text-xs">
                {[
                  ...requestable
                    .filter((k) => k.reason_required && k.reason_prompt)
                    .map((k) => `${k.name}: ${k.reason_prompt}`),
                  t("me.noteHint"),
                ].join(" ")}
              </p>
            </div>
            <SubmitButton size="md" className="sm:justify-self-start">
              {t("me.requestLeave")}
            </SubmitButton>
          </ActionForm>
          {(leave.data ?? []).length ? (
            <ul className="divide-border flex flex-col divide-y">
              {(leave.data ?? []).map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm">
                  <span className="font-semibold">
                    {formatDate(l.starts_on)}
                    {l.ends_on !== l.starts_on ? ` – ${formatDate(l.ends_on)}` : ""}
                  </span>
                  <span className="text-muted-foreground">
                    {typeName.get(l.leave_type_id) ?? t(`leaveKinds.${l.kind}`)}
                  </span>
                  <Badge tone={STATUS_TONE[l.status as keyof typeof STATUS_TONE] ?? "neutral"}>
                    {t(`status.${l.status}`)}
                  </Badge>
                  {l.decision_note ? <span className="w-full">{l.decision_note}</span> : null}
                  {!l.recorded_by &&
                  (l.status === "pending" || (l.status === "approved" && l.starts_on > today)) ? (
                    <ActionForm action={cancelLeave} className="ml-auto">
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="leaveId" value={l.id} />
                      <SubmitButton size="sm" variant="secondary">
                        {t("me.cancel")}
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("me.availability")}</CardTitle>
          <CardDescription>{t("me.availabilityHint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {(availability.data ?? []).length ? (
            <ul className="divide-border flex flex-col divide-y">
              {(availability.data ?? []).map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="w-28 font-semibold">{tw(String(a.weekday))}</span>
                  <span>
                    {a.start_time
                      ? `${a.start_time.slice(0, 5)}–${a.end_time?.slice(0, 5)}`
                      : t("notAvailableAllDay")}
                    {a.note ? ` · ${a.note}` : ""}
                    {a.starts_on || a.ends_on ? (
                      <span className="text-muted-foreground block text-xs">
                        {a.starts_on && a.ends_on
                          ? t("me.availabilityRange", {
                              from: formatDate(a.starts_on),
                              to: formatDate(a.ends_on),
                            })
                          : a.starts_on
                            ? t("me.availabilityFrom", { from: formatDate(a.starts_on) })
                            : t("me.availabilityUntil", { to: formatDate(a.ends_on!) })}
                      </span>
                    ) : null}
                    {a.status === "declined" && a.decision_note ? (
                      <span className="text-muted-foreground block text-xs">{a.decision_note}</span>
                    ) : null}
                  </span>
                  {a.status !== "approved" ? (
                    <Badge tone={a.status === "pending" ? "warning" : "danger"}>
                      {t(`me.availabilityStatus.${a.status}`)}
                    </Badge>
                  ) : null}
                  <ActionForm action={removeAvailability} className="ml-auto">
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="availabilityId" value={a.id} />
                    <SubmitButton size="sm" variant="ghost">
                      {t("me.remove")}
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          ) : null}
          <ActionForm action={addAvailability} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="orgSlug" value={slug} />
            <div className="flex flex-col gap-2">
              <Label htmlFor="av-day">{t("me.weekday")}</Label>
              <Select id="av-day" name="weekday" defaultValue="1">
                {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                  <option key={d} value={d}>
                    {tw(String(d))}
                  </option>
                ))}
              </Select>
            </div>
            <CheckboxTile name="allDay" value="on" label={t("me.allDay")} className="self-end" />
            <div className="flex flex-col gap-2">
              <Label htmlFor="av-start">{t("me.notFrom")}</Label>
              <Input id="av-start" name="start" type="time" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="av-end">{t("me.notUntil")}</Label>
              <Input id="av-end" name="end" type="time" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="av-from">{t("me.availabilityFromLabel")}</Label>
              <Input id="av-from" name="from" type="date" min={today} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="av-to">{t("me.availabilityToLabel")}</Label>
              <Input id="av-to" name="to" type="date" min={today} />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="av-note">{t("me.note")}</Label>
              <Input
                id="av-note"
                name="note"
                maxLength={120}
                placeholder={t("me.availabilityNoteHint")}
              />
            </div>
            <SubmitButton size="md" className="sm:justify-self-start">
              {t("me.addAvailability")}
            </SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
