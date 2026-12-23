import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CalendarX, DoorOpen, ScrollText, Sparkles, Wrench } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { addDays, formatDate, formatDateTime, formatLongDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import {
  ConsentFormEditor,
  ConsultationsForm,
  ConsultFormEditor,
  RoomForm,
  SettingsForm,
} from "@/modules/spa/components/forms";
import {
  BookingSettingsForm,
  ClosureForm,
  DeleteClosureButton,
  EquipmentForm,
  OpeningHoursForm,
  RoomCapacityForm,
} from "@/modules/spa/components/booking-setup-forms";
import {
  DepartmentLinkHelp,
  DepartmentLinkNotice,
} from "@/modules/spa/components/department-link-notice";
import { departmentLinkState } from "@/modules/spa/department-link";
import { loadBookingSetup, loadSetupLists } from "@/modules/spa/data";
import type { ConsultQuestion } from "@/modules/spa/schemas";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.setup");
  return { title: t("title") };
}

/** Spa set-up for the current property (spa managers): rooms, forms, consultations, the log. */
export default async function SpaSetupPage({ params }: PageProps<"/app/[orgSlug]/spa/setup">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  requirePermission(ws, "spa.manage");
  const t = await getTranslations("spa.setup");
  const ts = await getTranslations("spa");
  const slug = ws.organisation.slug;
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
  const org = ws.organisation.id;
  const aal2 = ws.user.aal === "aal2";
  const showLog = can(ws, "audit.view");
  const today = londonToday();
  const [setup, booking, departments, consentForm, consultForm, log] = await Promise.all([
    loadSetupLists(ws, supabase, current.id),
    loadBookingSetup(ws, supabase, current.id, today),
    supabase
      .from("departments")
      .select("id, name, location_id")
      .eq("organisation_id", org)
      .is("archived_at", null)
      .order("name")
      .order("id"),
    supabase
      .from("spa_consent_form_versions")
      .select("version, title, body, published_at")
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("spa_consult_form_versions")
      .select("version, questions, published_at")
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle(),
    showLog && aal2
      ? supabase.rpc("spa_consult_log", { p_org: org, p_from: addDays(today, -30), p_to: today })
      : Promise.resolve({ data: null, error: null }),
  ]);
  const s = setup.settings;
  const depts = (departments.data ?? []).filter(
    (d) => d.location_id === null || d.location_id === current.id,
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("title")}
        description={t("description")}
      />
      <SpaTabs ws={ws} />
      {setup.failed || booking.failed || departments.error ? (
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      ) : null}
      {setup.failed || departments.error ? null : (
        <DepartmentLinkNotice
          state={departmentLinkState(
            s?.department_id,
            depts.map((d) => d.id),
          )}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("settingsTitle")}</CardTitle>
          <CardDescription>{t("settingsBody")}</CardDescription>
        </CardHeader>
        <CardContent>
          <SettingsForm
            orgSlug={slug}
            locationId={current.id}
            departments={depts.map((d) => ({ id: d.id, name: d.name }))}
            departmentId={s?.department_id ?? null}
            idleMinutes={s?.consult_idle_minutes ?? 10}
          />
          <DepartmentLinkHelp />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("consultTitle")}</CardTitle>
          <CardDescription>{t("consultBody")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {s?.consult_enabled ? (
            <Alert tone="success">
              {t("consultOn", {
                months: s.consult_retention_months ?? 0,
                when: s.dpia_signed_off_at ? formatDate(s.dpia_signed_off_at.slice(0, 10)) : "—",
              })}
            </Alert>
          ) : (
            <Alert tone="warning">{t("dpiaNotice")}</Alert>
          )}
          {!s ? (
            <p className="text-muted-foreground text-sm">{t("settingsFirst")}</p>
          ) : aal2 ? (
            <ConsultationsForm
              orgSlug={slug}
              locationId={current.id}
              enabled={s.consult_enabled}
              retentionMonths={s.consult_retention_months}
            />
          ) : (
            <MfaRequired next={`/app/${slug}/spa/setup`} title={t("mfaTitle")} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("onlineTitle")}</CardTitle>
          <CardDescription>{t("onlineBody")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="secondary">
            <Link href={`/app/${slug}/spa/setup/online`}>{t("onlineOpen")}</Link>
          </Button>
        </CardContent>
      </Card>

      <section aria-labelledby="spa-rooms" className="flex flex-col gap-3">
        <SectionHeading
          id="spa-rooms"
          title={t("roomsTitle")}
          count={setup.rooms.filter((r) => !r.archived_at).length}
        />
        {setup.rooms.length ? (
          <ListRows label={t("roomsTitle")}>
            {setup.rooms.map((r) => (
              <ListRow
                key={r.id}
                icon={DoorOpen}
                tone={r.archived_at ? "neutral" : "accent"}
                title={r.name}
                meta={[t(`kinds.${r.kind}`), r.archived_at ? t("archived") : null]
                  .filter(Boolean)
                  .join(" · ")}
              />
            ))}
          </ListRows>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle>{t("addRoomTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <RoomForm orgSlug={slug} locationId={current.id} room={null} />
          </CardContent>
        </Card>
        {setup.rooms.length ? (
          <details>
            <summary className="text-accent-text min-h-11 cursor-pointer content-center text-sm font-semibold">
              {t("changeRooms")}
            </summary>
            <div className="flex flex-col gap-4 pt-3">
              {setup.rooms.map((r) => (
                <Card key={r.id}>
                  <CardContent className="pt-6">
                    <RoomForm orgSlug={slug} locationId={current.id} room={r} />
                  </CardContent>
                </Card>
              ))}
            </div>
          </details>
        ) : null}
      </section>

      <Card>
        <CardHeader>
          <CardTitle>{t("hoursTitle")}</CardTitle>
          <CardDescription>{t("hoursBody")}</CardDescription>
        </CardHeader>
        <CardContent>
          <OpeningHoursForm orgSlug={slug} locationId={current.id} hours={booking.hours} />
        </CardContent>
      </Card>

      <section aria-labelledby="spa-closures" className="flex flex-col gap-3">
        <SectionHeading
          id="spa-closures"
          title={t("closuresTitle")}
          description={t("closuresBody")}
          count={booking.closures.length}
        />
        {booking.closures.length ? (
          <ListRows label={t("closuresTitle")}>
            {booking.closures.map((c) => (
              <ListRow
                key={c.id}
                icon={CalendarX}
                tone="neutral"
                title={formatDate(c.on_date)}
                meta={c.reason ?? undefined}
                trailing={
                  <DeleteClosureButton orgSlug={slug} closure={c} label={formatDate(c.on_date)} />
                }
              />
            ))}
          </ListRows>
        ) : (
          <p className="text-muted-foreground text-sm">{t("noClosures")}</p>
        )}
        <Card>
          <CardContent className="pt-6">
            <ClosureForm orgSlug={slug} locationId={current.id} />
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="spa-equipment" className="flex flex-col gap-3">
        <SectionHeading
          id="spa-equipment"
          title={t("equipmentTitle")}
          description={t("equipmentBody")}
          count={booking.equipment.filter((e) => !e.archived_at).length}
        />
        {booking.equipment.map((e) => (
          <Card key={e.id}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Wrench aria-hidden className="size-4" />
                {e.name}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <EquipmentForm orgSlug={slug} locationId={current.id} item={e} />
            </CardContent>
          </Card>
        ))}
        <Card>
          <CardHeader>
            <CardTitle>{t("addEquipment")}</CardTitle>
          </CardHeader>
          <CardContent>
            <EquipmentForm orgSlug={slug} locationId={current.id} item={null} />
          </CardContent>
        </Card>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("bookingTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <BookingSettingsForm
              orgSlug={slug}
              locationId={current.id}
              turnover={s?.default_turnover_minutes ?? 10}
              retentionMonths={s?.guest_retention_months ?? 24}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("capacityTitle")}</CardTitle>
            <CardDescription>{t("capacityBody")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {setup.rooms
              .filter((r) => !r.archived_at)
              .map((r) => (
                <RoomCapacityForm key={r.id} orgSlug={slug} room={r} />
              ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("consentFormTitle")}</CardTitle>
            <CardDescription>
              {consentForm.data
                ? t("version", {
                    version: consentForm.data.version,
                    when: formatDateTime(consentForm.data.published_at),
                  })
                : t("notPublished")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ConsentFormEditor
              orgSlug={slug}
              locationId={current.id}
              title={consentForm.data?.title ?? t("consentTitleDefault")}
              body={consentForm.data?.body ?? ""}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("consultFormTitle")}</CardTitle>
            <CardDescription>
              {consultForm.data
                ? t("version", {
                    version: consultForm.data.version,
                    when: formatDateTime(consultForm.data.published_at),
                  })
                : t("starterNotice")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ConsultFormEditor
              orgSlug={slug}
              locationId={current.id}
              questions={(consultForm.data?.questions ?? []) as ConsultQuestion[]}
            />
          </CardContent>
        </Card>
      </div>

      {showLog ? (
        <section aria-labelledby="spa-log" className="flex flex-col gap-3">
          <SectionHeading id="spa-log" title={t("logTitle")} description={t("logBody")} />
          {!aal2 ? (
            <MfaRequired next={`/app/${slug}/spa/setup`} title={t("mfaTitle")} />
          ) : log.error ? (
            <Alert tone="danger">{ts("loadFailed")}</Alert>
          ) : log.data?.length ? (
            <ListRows label={t("logTitle")}>
              {log.data.map((row, i) => (
                <ListRow
                  key={`${row.at}-${i}`}
                  href={`/app/${slug}/spa/appointments/${row.appointment_id}`}
                  icon={ScrollText}
                  tone="neutral"
                  title={t(`logActions.${row.action}` as never)}
                  meta={[formatDateTime(row.at), row.actor_name ?? "—"].join(" · ")}
                />
              ))}
            </ListRows>
          ) : (
            <p className="text-muted-foreground text-sm">{t("logEmpty")}</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
