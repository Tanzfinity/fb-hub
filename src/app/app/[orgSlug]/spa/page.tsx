import type { Metadata } from "next";
import { OtherPropertyLine } from "@/components/other-property-line";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody, FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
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
        <PageHeader title={t("title")} />
        <EmptyState title={ts("noProperty")} />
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
  const hours = (min: number) => t("hoursValue", { hours: (min / 60).toFixed(1) });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />
      <SpaTabs ws={ws} />
      {!setup.failed && setup.treatments.length === 0 ? (
        <OtherPropertyLine ws={ws} what="treatments" />
      ) : null}
      {appts.error ||
      setup.failed ||
      staff.failed ||
      summary.error ||
      toPost.error ||
      requests.error ? (
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      ) : null}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <TintBox heading="h2" tone="peach" title={t("todayTitle")}>
          <FactRows
            facts={[
              { label: t("today"), value: live.length },
              { label: t("completed"), value: done },
              { label: t("needsYou"), value: needs.length, alert: needs.length > 0 },
              Boolean(requests.count) && {
                label: t("onlineRequests"),
                value: (
                  <Link href={`${base}/bookings`} className="text-accent-text underline">
                    {requests.count}
                    <span className="sr-only"> {t("onlineRequestsOpen")}</span>
                  </Link>
                ),
              },
              ...(figures
                ? [
                    { label: t("revenueToday"), value: formatPence(figures.revenue_gross_pence) },
                    { label: t("roomUse"), value: pct(figures.room_utilisation_pct) },
                    {
                      label:
                        figures.therapist_basis === "shifts"
                          ? t("therapistUseShifts")
                          : t("therapistUseHours"),
                      value: pct(figures.therapist_utilisation_pct),
                    },
                    { label: t("waitlistToday"), value: figures.waitlist_not_booked },
                  ]
                : []),
            ]}
          />
        </TintBox>
        <TintBox heading="h2" tone="mauve" title={t("byTherapist")}>
          {staff.therapists.length ? (
            <FactRows
              facts={staff.therapists.map((p) => ({
                label: p.name,
                value: hours(byTherapist.get(p.id) ?? 0),
              }))}
            />
          ) : (
            <BoxBody>{t("noTherapists")}</BoxBody>
          )}
        </TintBox>
        <TintBox heading="h2" tone="cream" title={t("byRoom")}>
          {setup.rooms.some((r) => !r.archived_at) ? (
            <FactRows
              facts={setup.rooms
                .filter((r) => !r.archived_at)
                .map((r) => ({ label: r.name, value: hours(byRoom.get(r.id) ?? 0) }))}
            />
          ) : (
            <BoxBody>{t("noRooms")}</BoxBody>
          )}
        </TintBox>
      </div>

      {canBook && !toPost.error ? (
        <ListRows title={t("toPost")} count={posting.length}>
          {posting.length ? (
            posting.map((p) => (
              <ActionRow
                key={p.booking_id}
                title={t("toPostRow", {
                  ref: p.ref,
                  room: p.guest_stay_ref ?? "—",
                  total: formatPence(p.total_pence),
                })}
                meta={
                  p.completed_on ? t("completedOn", { date: formatDate(p.completed_on) }) : null
                }
              >
                <div className="flex shrink-0 items-center gap-2">
                  <Button asChild variant="secondary" size="sm">
                    <Link href={`${base}/bookings/${p.ref}`}>
                      {t("open")}
                      <span className="sr-only"> {p.ref}</span>
                    </Link>
                  </Button>
                  <MarkPostedButton
                    orgSlug={ws.organisation.slug}
                    bookingId={p.booking_id}
                    label={t("markPostedFor", { ref: p.ref })}
                  />
                </div>
              </ActionRow>
            ))
          ) : (
            <EmptyState title={t("toPostNone")} />
          )}
        </ListRows>
      ) : null}
    </div>
  );
}
