import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CalendarDays, LockKeyhole, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatLongDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { loadAppointments, loadSetupLists, londonWindow } from "@/modules/spa/data";
import { londonTime } from "@/modules/spa/diary";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.myDay");
  return { title: t("title") };
}

/** "My spa day" (board Spa 3): the signed-in therapist's bookings today, phone first. */
export default async function SpaMyDayPage({ params }: PageProps<"/app/[orgSlug]/spa/my-day">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  const t = await getTranslations("spa.myDay");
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
  const [appts, setup] = await Promise.all([
    loadAppointments(ws, supabase, current.id, londonWindow(londonToday(), 1), ws.membershipId),
    loadSetupLists(ws, supabase, current.id),
  ]);
  const list = (appts.data ?? []).filter((a) => a.status !== "cancelled");
  const treatment = new Map(setup.treatments.map((tr) => [tr.id, tr]));
  const room = new Map(setup.rooms.map((r) => [r.id, r.name]));
  const now = new Date().toISOString();
  const next = list.find(
    (a) => a.ends_at > now && (a.status === "booked" || a.status === "checked_in"),
  );
  const nextNeedsConsult = Boolean(
    next?.treatment_id && treatment.get(next.treatment_id)?.needs_consultation,
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("title")}
        description={t("description")}
      />
      <SpaTabs ws={ws} />
      {appts.error ? <Alert tone="danger">{ts("loadFailed")}</Alert> : null}
      {next ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("next", { time: londonTime(next.starts_at) })}</CardTitle>
            <CardDescription>
              {[
                next.guest_name ?? t("importedGuest"),
                next.treatment_id ? treatment.get(next.treatment_id)?.name : null,
                next.room_id ? room.get(next.room_id) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button
              asChild
              variant={nextNeedsConsult && can(ws, "spa.consult") ? "secondary" : "primary"}
            >
              <Link href={`${base}/appointments/${next.id}`}>{t("openAppointment")}</Link>
            </Button>
            {nextNeedsConsult && can(ws, "spa.consult") ? (
              <Button asChild>
                <Link href={`${base}/appointments/${next.id}#consultation`}>
                  <LockKeyhole className="size-4" aria-hidden />
                  {t("openConsultation")}
                </Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
      {list.length ? (
        <ListRows label={t("title")}>
          {list.map((a) => (
            <ListRow
              key={a.id}
              href={`${base}/appointments/${a.id}`}
              icon={CalendarDays}
              tone={a.clash ? "danger" : "accent"}
              title={`${londonTime(a.starts_at)}–${londonTime(a.ends_at)} · ${a.guest_name ?? t("importedGuest")}`}
              meta={[
                a.treatment_id ? treatment.get(a.treatment_id)?.name : null,
                a.room_id ? room.get(a.room_id) : null,
                a.status !== "booked"
                  ? ts(`statusNames.${a.status}`)
                  : a.confirmed
                    ? ts("diaryForms.statuses.confirmed")
                    : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          ))}
        </ListRows>
      ) : (
        <EmptyState icon={CalendarDays} title={t("empty")} />
      )}
    </div>
  );
}
