import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { buttonVariants } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { clashingShift } from "@/modules/rota/swap-clash";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import {
  addDays,
  formatDate,
  isoToLondonLocal,
  londonLocalToIso,
  londonToday,
  nowMs,
} from "@/core/time";
import { mondayOf, weekBounds } from "@/modules/rota/week";
import { myWeek, teamToday } from "@/modules/rota/team-today";
import { getCurrentProperty } from "@/core/properties";
import { loadHolidayBalances } from "@/modules/rota/entitlement-data";
import { HolidayBalanceLine, HolidayBalanceView } from "@/modules/rota/components/holiday-balance";
import { offerShift, takeShift, withdrawOffer } from "@/modules/rota/planning-actions";
import { listTeam } from "@/core/people";
import { missedClockOut, paidMinutes } from "@/modules/time/attendance";
import { ClockPinCard } from "@/modules/time/components/clock-pin-card";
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
  const trq = await getTranslations("requests");
  const supabase = await createClient();
  const org = ws.organisation.id;
  const today = londonToday();
  // From this Monday, for the week strip (upcoming shifts are filtered to the future below).
  const from = weekBounds(mondayOf(today)).startIso;
  const seeTeam = can(ws, "rota.view");
  const slug = ws.organisation.slug;

  const timeOn = ws.enabledModules.has("time_attendance") && can(ws, "time.clock");
  const [shifts, claims, locations, swaps, balances, team, myTime, removed, property, teamShifts] =
    await Promise.all([
      loaded(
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
      ),
      loaded(
        supabase
          .from("shift_claims")
          .select("id, status, shift_id, created_at")
          .eq("organisation_id", org)
          .eq("membership_id", ws.membershipId)
          .order("created_at", { ascending: false })
          .limit(10),
      ),
      loaded(supabase.from("locations").select("id, name").eq("organisation_id", org)),
      loaded(
        supabase
          .from("shift_swaps")
          .select(
            "id, shift_id, from_membership_id, to_membership_id, taker_membership_id, return_shift_id, status, note, created_at",
          )
          .eq("organisation_id", org)
          .in("status", ["offered", "accepted"])
          .order("created_at", { ascending: false })
          .limit(30),
      ),
      loadHolidayBalances(supabase, org, [ws.membershipId], today).catch(() => new Map()),
      listTeam(ws),
      loaded(
        timeOn
          ? supabase
              .from("time_entries")
              .select(
                "id, membership_id, shift_id, clock_in_at, clock_out_at, break_minutes_override, in_outside, out_outside, in_distance_m, status, no_clock_out",
              )
              .eq("organisation_id", org)
              .eq("membership_id", ws.membershipId)
              .gte("clock_in_at", new Date(nowMs() - 14 * 864e5).toISOString())
              .order("clock_in_at", { ascending: false })
          : Promise.resolve({ data: [] as never[] }),
      ),
      // Shifts of mine removed at a publication (RLS: only announced removals of my own shifts).
      loaded(
        supabase
          .from("shift_history")
          .select("id, before, shift_starts_at, announced_at")
          .eq("organisation_id", org)
          .eq("action", "cancelled")
          .not("announced_at", "is", null)
          .gte("shift_starts_at", new Date(nowMs() - 864e5).toISOString())
          .order("announced_at", { ascending: false })
          .limit(10),
      ),
      getCurrentProperty(ws),
      // Who's on today (board ST2): the published rota where they work (RLS: rota.view). A day
      // either side, since an unannounced change can move a shift; teamToday() keeps today's.
      seeTeam
        ? supabase
            .from("shifts")
            .select(
              "id, location_id, department_id, membership_id, starts_at, ends_at, role_label, changed_since_publish, published_version",
            )
            .eq("organisation_id", org)
            .eq("status", "published")
            .lt("starts_at", londonLocalToIso(`${addDays(today, 2)}T00:00`)!)
            .gt("ends_at", londonLocalToIso(`${addDays(today, -1)}T00:00`)!)
            .order("starts_at")
            .order("id")
            .limit(300)
        : Promise.resolve({ data: [] as never[], error: null }),
    ]);
  const timeIds = (myTime.data ?? []).map((e) => e.id);
  const { data: myBreaks } = timeIds.length
    ? await loaded(
        supabase
          .from("time_breaks")
          .select("entry_id, started_at, ended_at")
          .in("entry_id", timeIds),
      )
    : { data: [] as { entry_id: string; started_at: string; ended_at: string | null }[] };
  const breakList = (myBreaks ?? []).map((b) => ({
    entryId: b.entry_id,
    startedAt: b.started_at,
    endedAt: b.ended_at,
  }));
  const swapShiftIds = [...new Set((swaps.data ?? []).map((w) => w.shift_id))];
  const { data: swapShifts } = swapShiftIds.length
    ? await loaded(
        supabase
          .from("shifts")
          .select("id, location_id, starts_at, ends_at")
          .in("id", swapShiftIds),
      )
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
  const balance = balances.get(ws.membershipId) ?? null;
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
  const week = myWeek(announced, today);
  const onToday = teamToday((teamShifts.data ?? []).map(asAnnounced), {
    today,
    me: ws.membershipId,
    locationId: property.current?.id ?? null,
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("myShifts")}
        back={{ href: `/app/${slug}/rota`, label: t("backToRota") }}
      />
      <div className="grid items-start gap-6 lg:grid-cols-2">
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
          <CardHeader
            action={
              <span className="text-muted-foreground text-sm tabular-nums">
                {t("me.weekHours", { hours: week.hours })}
              </span>
            }
          >
            <CardTitle>{t("me.weekTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="grid grid-cols-7 gap-1">
              {week.days.map((d) => (
                <li
                  key={d.date}
                  aria-current={d.isToday ? "date" : undefined}
                  className={`flex min-h-16 flex-col items-center gap-0.5 rounded-xl px-0.5 py-1.5 text-center ${
                    d.isToday ? "bg-primary text-primary-foreground" : "bg-surface-muted"
                  }`}
                >
                  <span className="text-xs font-semibold">{tw(String(dow(d.date)))}</span>
                  <span className="text-sm font-bold tabular-nums">{d.date.slice(8, 10)}</span>
                  <span className="text-[11px] leading-tight tabular-nums">
                    {d.shifts.length ? hhmm(d.shifts[0].starts_at) : t("me.dayOff")}
                  </span>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>

        {seeTeam ? (
          <Card>
            <CardHeader>
              <CardTitle>{t("me.teamTitle")}</CardTitle>
              <CardDescription>{t("me.teamHint")}</CardDescription>
            </CardHeader>
            <CardContent>
              {teamShifts.error ? (
                <p className="text-muted-foreground text-sm">{t("me.teamFailed")}</p>
              ) : onToday.filter((r) => !r.isMe).length === 0 ? (
                <p className="text-muted-foreground text-sm">{t("me.teamNone")}</p>
              ) : (
                <ul className="divide-border flex flex-col divide-y">
                  {onToday.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                      <span className="min-w-0 flex-1 font-semibold">
                        {r.isMe ? t("me.you") : (who.get(r.membership_id ?? "") ?? t("someone"))}
                        {r.role_label ? (
                          <span className="text-muted-foreground ml-2 text-sm font-normal">
                            {r.role_label}
                          </span>
                        ) : null}
                      </span>
                      <span className="text-sm tabular-nums">
                        {hhmm(r.starts_at)}–{hhmm(r.ends_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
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
                          t("me.shiftHours", {
                            n: Math.round(hours * 10) / 10,
                            b: s.break_minutes,
                          }),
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
                          <summary className="text-accent-text inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold">
                            {t("swap.offer")}
                          </summary>
                          <ActionForm
                            action={offerShift}
                            className="mt-3 grid gap-3 sm:grid-cols-2"
                          >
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
                      noClockOut: e.no_clock_out,
                    };
                    const missed = missedClockOut(entry, nowIso);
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
                          {e.clock_out_at ? hhmm(e.clock_out_at) : missed ? "" : t("time.stillIn")}
                        </span>
                        <span className="text-muted-foreground">
                          {missed
                            ? t("time.missed")
                            : t("time.paid", { h: Math.floor(paid / 60), m: paid % 60 })}
                        </span>
                        <Badge
                          tone={e.status === "approved" ? "success" : "neutral"}
                          className="ml-auto"
                        >
                          {missed ? t("time.noClockOut") : t(`time.status.${e.status}`)}
                        </Badge>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="border-border border-t pt-4">
                <h3 className="mb-2 text-sm font-semibold">{t("time.pinTitle")}</h3>
                <ClockPinCard orgSlug={slug} />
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
                  const clash = clashingShift(sh, upcoming);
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
                      {clash ? (
                        <Alert tone="warning" live={false}>
                          {t("swap.clash", { shift: when(clash) })}
                        </Alert>
                      ) : null}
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
                  <span>{t("me.claimMade", { date: formatDate(c.created_at) })}</span>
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
            <CardTitle>{trq("card.title")}</CardTitle>
            <CardDescription>{trq("card.hint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="md:hidden">
              <HolidayBalanceView balance={balance} idPrefix="me-balance" sideBySide />
            </div>
            <div className="max-md:hidden">
              <HolidayBalanceLine balance={balance} />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Link
                href={`/app/${slug}/requests?new=leave#leave`}
                className={buttonVariants({ variant: "primary", size: "lg" })}
              >
                {trq("newLeave")}
              </Link>
              <Link
                href={`/app/${slug}/requests?new=unavailability#unavailability`}
                className={buttonVariants({ variant: "secondary", size: "lg" })}
              >
                {trq("newUnavailability")}
              </Link>
            </div>
            <Link
              href={`/app/${slug}/requests`}
              className="text-accent-text inline-flex min-h-11 items-center self-start text-sm font-semibold hover:underline"
            >
              {trq("card.myRequests")}
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
