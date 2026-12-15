import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import {
  CalendarCheck2,
  CalendarDays,
  CircleAlert,
  DoorOpen,
  Sparkles,
  UserRound,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { StatTile, StatTileRow } from "@/components/ui/stat-tile";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatLongDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { loadAppointments, loadSetupLists, loadTherapists, londonWindow } from "@/modules/spa/data";
import { lengthMinutes } from "@/modules/spa/diary";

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
  const [appts, setup, staff] = await Promise.all([
    loadAppointments(ws, supabase, current.id, londonWindow(today, 1)),
    loadSetupLists(ws, supabase, current.id),
    loadTherapists(ws, supabase),
  ]);
  const live = (appts.data ?? []).filter((a) => a.status !== "cancelled" && a.status !== "no_show");
  const done = live.filter((a) => a.status === "completed").length;
  const needs = live.filter((a) => a.clash || a.unmapped_code || !a.therapist_id || !a.room_id);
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
      {appts.error || setup.failed || staff.failed ? (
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
      </StatTileRow>

      <div className="grid gap-6 lg:grid-cols-2">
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
      </ListRows>
    </div>
  );
}
