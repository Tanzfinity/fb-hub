import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import {
  BedDouble,
  CalendarCheck2,
  CalendarDays,
  CircleAlert,
  DoorOpen,
  Globe,
  Hourglass,
  PoundSterling,
  Sparkles,
  UserRound,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { StatTile, StatTileRow } from "@/components/ui/stat-tile";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatLongDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import type { SpaSummary } from "@/modules/reporting/reports/spa-rows";
import { MarkPostedButton } from "@/modules/spa/components/booking-forms";
import { loadAppointments, loadSetupLists, loadTherapists, londonWindow } from "@/modules/spa/data";
import { clashes, isLive, lengthMinutes, withNeeds } from "@/modules/spa/diary";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.dashboard");
  return { title: t("title") };
}

/** Spa dashboard: today's counts at the current property. Counts only, no guest details. */
export default async function SpaDashboardPage({ params }: PageProps<"/app/[orgSlug]/spa">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  const t = await getTranslations("spa.dashboard");
  const ts = await getTranslations("spa");
  const base = `/app/${ws.organisation.slug}/spa`;
  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
        <EmptyState icon={Sparkles} title={ts("noProperty")} />
      </div>
    );
  }
  const supabase = await createClient();
  const today = londonToday();
  const canBook = can(ws, "spa.book");
  const [appts, setup, staff, summary, toPost, requests] = await Promise.all([
    loadAppointments(ws, supabase, current.id, londonWindow(today, 1)),
    loadSetupLists(ws, supabase, current.id),
    loadTherapists(ws, supabase),
    can(ws, "spa.view")
      ? supabase.rpc("spa_booking_summary", {
          p_org: ws.organisation.id,
          p_locations: [current.id],
          p_from: today,
          p_to: today,
        })
      : Promise.resolve({ data: null, error: null }),
    canBook
      ? supabase.rpc("spa_to_post", { p_org: ws.organisation.id, p_location: current.id })
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("spa_bookings")
      .select("id, lines:spa_appointments!inner(id)", { count: "exact", head: true })
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", current.id)
      .eq("status", "requested")
      .gt("lines.starts_at", new Date().toISOString()),
  ]);
  const figures = (summary.data ?? null) as SpaSummary | null;
  const pct = (n: number | null | undefined) =>
    n === null || n === undefined ? "—" : `${Number(n)}%`;
  const posting = toPost.data ?? [];
  const live = (appts.data ?? []).filter(isLive);
  const done = live.filter((a) => a.status === "completed").length;
  const needs = clashes(
    withNeeds(
      live,
      setup.treatments.map((x) => ({ id: x.id, needsTherapist: x.needs_therapist })),
    ),
  );
  const minutesBy = (key: "therapist_id" | "room_id") => {
    const m = new Map<string, number>();
    for (const a of live) {
      const k = a[key];
      if (k) m.set(k, (m.get(k) ?? 0) + lengthMinutes(a));
    }
    return m;
  };
  const byTherapist = minutesBy("therapist_id");
  const byRoom = minutesBy("room_id");
  const hours = (min: number) => t("hours", { hours: (min / 60).toFixed(1) });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("title")}
        description={t("description")}
      />
      <SpaTabs ws={ws} />
      {appts.error ||
      setup.failed ||
      staff.failed ||
      summary.error ||
      toPost.error ||
      requests.error ? (
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      ) : null}
      <StatTileRow>
        <StatTile icon={CalendarDays} tone="accent" label={t("today")} value={live.length} />
        <StatTile icon={CalendarCheck2} tone="success" label={t("completed")} value={done} />
        <StatTile
          icon={CircleAlert}
          tone={needs.length ? "danger" : "neutral"}
          label={t("needsYou")}
          value={needs.length}
        />
        {requests.count ? (
          <StatTile
            icon={Globe}
            tone="warning"
            label={t("onlineRequests")}
            value={
              <Link href={`${base}/bookings`} className="text-accent-text underline">
                {requests.count}
                <span className="sr-only"> {t("onlineRequestsOpen")}</span>
              </Link>
            }
          />
        ) : null}
      </StatTileRow>
      {figures ? (
        <StatTileRow>
          <StatTile
            icon={PoundSterling}
            tone="accent"
            label={t("revenueToday")}
            value={formatPence(figures.revenue_gross_pence)}
          />
          <StatTile
            icon={DoorOpen}
            tone="neutral"
            label={t("roomUse")}
            value={pct(figures.room_utilisation_pct)}
          />
          <StatTile
            icon={UserRound}
            tone="neutral"
            label={
              figures.therapist_basis === "shifts"
                ? t("therapistUseShifts")
                : t("therapistUseHours")
            }
            value={pct(figures.therapist_utilisation_pct)}
          />
          <StatTile
            icon={Hourglass}
            tone={figures.waitlist_not_booked ? "warning" : "neutral"}
            label={t("waitlistToday")}
            value={figures.waitlist_not_booked}
          />
        </StatTileRow>
      ) : null}

      {canBook ? (
        <section aria-labelledby="spa-to-post" className="flex flex-col gap-3">
          <SectionHeading
            id="spa-to-post"
            title={t("toPost")}
            count={toPost.error ? undefined : posting.length}
          />
          {toPost.error ? null : posting.length ? (
            <ListRows label={t("toPost")}>
              {posting.map((p) => (
                <ListRow
                  key={p.booking_id}
                  icon={BedDouble}
                  tone="warning"
                  title={t("toPostRow", {
                    ref: p.ref,
                    room: p.guest_stay_ref ?? "—",
                    total: formatPence(p.total_pence),
                  })}
                  meta={
                    p.completed_on ? t("completedOn", { date: formatDate(p.completed_on) }) : null
                  }
                  trailing={
                    <span className="flex shrink-0 items-center gap-2">
                      <Link
                        href={`${base}/bookings/${p.ref}`}
                        className="text-accent-text min-h-11 content-center text-sm font-semibold sm:min-h-0"
                      >
                        {t("open")}
                        <span className="sr-only"> {p.ref}</span>
                      </Link>
                      <MarkPostedButton
                        orgSlug={ws.organisation.slug}
                        bookingId={p.booking_id}
                        label={t("markPostedFor", { ref: p.ref })}
                      />
                    </span>
                  }
                />
              ))}
            </ListRows>
          ) : (
            <p className="text-muted-foreground text-sm">{t("toPostNone")}</p>
          )}
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-labelledby="spa-by-therapist" className="flex flex-col gap-3">
          <SectionHeading id="spa-by-therapist" title={t("byTherapist")} />
          {staff.therapists.length ? (
            <ListRows label={t("byTherapist")}>
              {staff.therapists.map((p) => (
                <ListRow
                  key={p.id}
                  icon={UserRound}
                  tone="accent"
                  title={p.name}
                  meta={hours(byTherapist.get(p.id) ?? 0)}
                />
              ))}
            </ListRows>
          ) : (
            <p className="text-muted-foreground text-sm">{t("noTherapists")}</p>
          )}
        </section>
        <section aria-labelledby="spa-by-room" className="flex flex-col gap-3">
          <SectionHeading id="spa-by-room" title={t("byRoom")} />
          {setup.rooms.some((r) => !r.archived_at) ? (
            <ListRows label={t("byRoom")}>
              {setup.rooms
                .filter((r) => !r.archived_at)
                .map((r) => (
                  <ListRow
                    key={r.id}
                    icon={DoorOpen}
                    tone="accent"
                    title={r.name}
                    meta={hours(byRoom.get(r.id) ?? 0)}
                  />
                ))}
            </ListRows>
          ) : (
            <p className="text-muted-foreground text-sm">{t("noRooms")}</p>
          )}
        </section>
      </div>
      <ListRows label={t("links")}>
        <ListRow href={`${base}/diary`} icon={CalendarDays} tone="accent" title={t("openDiary")} />
        <ListRow href={`${base}/my-day`} icon={UserRound} tone="accent" title={t("openMyDay")} />
        <ListRow
          href={`${base}/bookings`}
          icon={CalendarCheck2}
          tone="accent"
          title={t("openBookings")}
        />
      </ListRows>
    </div>
  );
}
