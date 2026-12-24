import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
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
        <PageHeader title={t("title")} />
        <EmptyState title={ts("noProperty")} />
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
      <PageHeader title={t("title")} description={t("description")} />
      <SpaTabs ws={ws} />
      {appts.error ? <Alert tone="danger">{ts("loadFailed")}</Alert> : null}
      {next ? (
        <TintBox
          heading="h2"
          tone="peach"
          title={t("next", { time: londonTime(next.starts_at) })}
          description={[
            next.guest_name ?? t("importedGuest"),
            next.treatment_id ? treatment.get(next.treatment_id)?.name : null,
            next.room_id ? room.get(next.room_id) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        >
          <BoxBody className="flex-row flex-wrap gap-2">
            <Button
              asChild
              variant={nextNeedsConsult && can(ws, "spa.consult") ? "secondary" : "primary"}
            >
              <Link href={`${base}/appointments/${next.id}`}>{t("openAppointment")}</Link>
            </Button>
            {nextNeedsConsult && can(ws, "spa.consult") ? (
              <Button asChild>
                <Link href={`${base}/appointments/${next.id}#consultation`}>
                  {t("openConsultation")}
                </Link>
              </Button>
            ) : null}
          </BoxBody>
        </TintBox>
      ) : null}
      {list.length ? (
        <ListRows title={ts("dashboard.today")} count={list.length} tone="mauve">
          {list.map((a) => (
            <ListRow
              key={a.id}
              href={`${base}/appointments/${a.id}`}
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
        <EmptyState title={t("empty")} />
      )}
    </div>
  );
}
