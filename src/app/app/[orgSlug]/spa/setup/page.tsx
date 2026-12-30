import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { addDays, formatDate, formatDateTime, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import {
  ConsentFormEditor,
  ConsultationsForm,
  ConsultFormEditor,
  ImportForm,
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
import { SETUP_TABS, SpaSetupTabs } from "@/modules/spa/components/setup-tabs";
import { loadBookingConnection, loadBookingSetup, loadSetupLists } from "@/modules/spa/data";
import type { ConsultQuestion } from "@/modules/spa/schemas";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.setup");
  return { title: t("title") };
}

/**
 * Spa set-up for the current property (spa managers), one part at a time (`?tab=`): settings,
 * rooms and equipment, opening hours, booking rules, consultations and their log.
 */
export default async function SpaSetupPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/spa/setup">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const tab = SETUP_TABS.find((x) => x === sp.tab) ?? "general";
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  requirePermission(ws, "spa.manage");
  const t = await getTranslations("spa.setup");
  const ts = await getTranslations("spa");
  const td = await getTranslations("spa.diary");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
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
  const org = ws.organisation.id;
  const aal2 = twoStepOk(ws);
  const showLog = can(ws, "audit.view");
  const today = londonToday();
  const [setup, booking, departments, consentForm, consultForm, log, connection] =
    await Promise.all([
      loadSetupLists(ws, supabase, current.id),
      loadBookingSetup(ws, supabase, current.id, today),
      supabase
        .from("departments")
        .select("id, name, location_id")
        .eq("organisation_id", org)
        .is("archived_at", null)
        .order("name")
        .order("id"),
      loaded(
        supabase
          .from("spa_consent_form_versions")
          .select("version, title, body, published_at")
          .eq("organisation_id", org)
          .eq("location_id", current.id)
          .order("version", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ),
      loaded(
        supabase
          .from("spa_consult_form_versions")
          .select("version, questions, published_at")
          .eq("organisation_id", org)
          .eq("location_id", current.id)
          .order("version", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ),
      showLog && aal2
        ? supabase.rpc("spa_consult_log", { p_org: org, p_from: addDays(today, -30), p_to: today })
        : Promise.resolve({ data: null, error: null }),
      loadBookingConnection(ws, supabase, current.id),
    ]);
  const s = setup.settings;
  const depts = (departments.data ?? []).filter(
    (d) => d.location_id === null || d.location_id === current.id,
  );

  const base = `/app/${slug}/spa/setup`;
  const here = tab === "general" ? base : `${base}?tab=${tab}`;
  /** The add form that is open: a room or equipment on that tab, a closed day under the hours. */
  const adding =
    tab === "rooms" && (sp.new === "room" || sp.new === "equipment")
      ? sp.new
      : tab === "hours" && sp.new === "closure"
        ? sp.new
        : null;
  const cancel = (
    <Button asChild variant="secondary" className="self-start">
      <Link href={here}>{tc("cancel")}</Link>
    </Button>
  );
  const addLink = (what: "room" | "equipment" | "closure", label: string) =>
    adding === what ? undefined : (
      <Button asChild variant="secondary" size="sm">
        <Link href={`${here}&new=${what}`}>{label}</Link>
      </Button>
    );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />
      <SpaTabs ws={ws} />
      <SpaSetupTabs orgSlug={slug} open={tab} />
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

      {tab === "general" ? (
        <>
          <TintBox
            heading="h2"
            tone="peach"
            title={t("settingsTitle")}
            description={t("settingsBody")}
          >
            <BoxBody>
              <SettingsForm
                orgSlug={slug}
                locationId={current.id}
                departments={depts.map((d) => ({ id: d.id, name: d.name }))}
                departmentId={s?.department_id ?? null}
                idleMinutes={s?.consult_idle_minutes ?? 10}
              />
              <DepartmentLinkHelp />
            </BoxBody>
          </TintBox>
          <TintBox
            heading="h2"
            tone="mauve"
            title={td("bookingSystem")}
            description={
              connection
                ? td("connected", {
                    status: td(`connection.${connection.status}`),
                    when: connection.last_synced_at
                      ? formatDate(connection.last_synced_at.slice(0, 10))
                      : td("never"),
                  })
                : td("notConnected")
            }
          >
            <BoxBody>
              <p>{td("importRules")}</p>
              {connection?.status === "active" && can(ws, "integrations.manage") ? (
                <ImportForm orgSlug={slug} locationId={current.id} />
              ) : null}
            </BoxBody>
          </TintBox>
        </>
      ) : null}

      {tab === "rooms" ? (
        <>
          {adding === "room" ? (
            <TintBox heading="h2" tone="mauve" title={t("addRoomTitle")}>
              <BoxBody>
                <RoomForm orgSlug={slug} locationId={current.id} room={null} />
                {cancel}
              </BoxBody>
            </TintBox>
          ) : null}
          {adding === "equipment" ? (
            <TintBox heading="h2" tone="mauve" title={t("addEquipment")}>
              <BoxBody>
                <EquipmentForm orgSlug={slug} locationId={current.id} item={null} />
                {cancel}
              </BoxBody>
            </TintBox>
          ) : null}
          <ListRows
            id="spa-rooms"
            className="scroll-mt-24"
            title={t("roomsTitle")}
            count={setup.rooms.filter((r) => !r.archived_at).length}
            action={addLink("room", t("addRoomTitle"))}
          >
            {setup.rooms.length ? (
              setup.rooms.map((r) => (
                <OpenRow
                  key={r.id}
                  title={r.name}
                  meta={t(`kinds.${r.kind}`)}
                  word={r.archived_at ? t("archived") : undefined}
                >
                  <div className="flex flex-col gap-6">
                    <RoomForm orgSlug={slug} locationId={current.id} room={r} />
                    {r.archived_at ? null : (
                      <div className="border-border flex flex-col gap-3 border-t pt-4">
                        <h3 className="font-bold">{t("capacityTitle")}</h3>
                        <p className="text-muted-foreground text-sm">{t("capacityBody")}</p>
                        <RoomCapacityForm orgSlug={slug} room={r} />
                      </div>
                    )}
                  </div>
                </OpenRow>
              ))
            ) : (
              <EmptyState title={ts("dashboard.noRooms")} />
            )}
          </ListRows>
          <ListRows
            tone="mauve"
            title={t("equipmentTitle")}
            description={t("equipmentBody")}
            count={booking.equipment.filter((e) => !e.archived_at).length}
            action={addLink("equipment", t("addEquipment"))}
          >
            {booking.equipment.length ? (
              booking.equipment.map((e) => (
                <OpenRow
                  key={e.id}
                  title={e.name}
                  word={e.archived_at ? t("archived") : e.quantity}
                >
                  <EquipmentForm orgSlug={slug} locationId={current.id} item={e} />
                </OpenRow>
              ))
            ) : (
              <EmptyState title={t("noEquipment")} />
            )}
          </ListRows>
        </>
      ) : null}

      {tab === "hours" ? (
        <>
          <TintBox heading="h2" tone="peach" title={t("hoursTitle")} description={t("hoursBody")}>
            <BoxBody>
              <OpeningHoursForm orgSlug={slug} locationId={current.id} hours={booking.hours} />
            </BoxBody>
          </TintBox>
          {adding === "closure" ? (
            <TintBox heading="h2" tone="cream" title={t("addClosure")}>
              <BoxBody>
                <ClosureForm orgSlug={slug} locationId={current.id} />
                {cancel}
              </BoxBody>
            </TintBox>
          ) : null}
          <ListRows
            tone="mauve"
            title={t("closuresTitle")}
            description={t("closuresBody")}
            count={booking.closures.length}
            action={addLink("closure", t("addClosure"))}
          >
            {booking.closures.length ? (
              booking.closures.map((c) => (
                <ListRow
                  key={c.id}
                  title={formatDate(c.on_date)}
                  meta={c.reason ?? undefined}
                  trailing={
                    <DeleteClosureButton orgSlug={slug} closure={c} label={formatDate(c.on_date)} />
                  }
                />
              ))
            ) : (
              <EmptyState title={t("noClosures")} />
            )}
          </ListRows>
        </>
      ) : null}

      {tab === "booking" ? (
        <TintBox heading="h2" tone="peach" title={t("bookingTitle")}>
          <BoxBody>
            <BookingSettingsForm
              orgSlug={slug}
              locationId={current.id}
              turnover={s?.default_turnover_minutes ?? 10}
              retentionMonths={s?.guest_retention_months ?? 24}
            />
          </BoxBody>
        </TintBox>
      ) : null}

      {tab === "consultations" ? (
        <>
          <TintBox
            heading="h2"
            tone="peach"
            title={t("consultTitle")}
            description={t("consultBody")}
          >
            <BoxBody>
              {s?.consult_enabled ? (
                <Alert tone="success">
                  {t("consultOn", {
                    months: s.consult_retention_months ?? 0,
                    when: s.dpia_signed_off_at
                      ? formatDate(s.dpia_signed_off_at.slice(0, 10))
                      : "—",
                  })}
                </Alert>
              ) : (
                <Alert tone="warning">{t("dpiaNotice")}</Alert>
              )}
              {!s ? (
                <p className="text-muted-foreground">{t("settingsFirst")}</p>
              ) : aal2 ? (
                <ConsultationsForm
                  orgSlug={slug}
                  locationId={current.id}
                  enabled={s.consult_enabled}
                  retentionMonths={s.consult_retention_months}
                />
              ) : null}
            </BoxBody>
          </TintBox>
          {/* Once for the tab: switching consultations and reading their log both need it. */}
          {!aal2 && (s || showLog) ? <MfaRequired next={here} title={t("mfaTitle")} /> : null}
          <TintBox heading="h2" tone="mauve" title={t("formsTitle")}>
            <OpenRows>
              <OpenRow
                title={t("consentFormTitle")}
                meta={
                  consentForm.data
                    ? t("version", {
                        version: consentForm.data.version,
                        when: formatDateTime(consentForm.data.published_at),
                      })
                    : t("notPublished")
                }
              >
                <ConsentFormEditor
                  orgSlug={slug}
                  locationId={current.id}
                  title={consentForm.data?.title ?? t("consentTitleDefault")}
                  body={consentForm.data?.body ?? ""}
                />
              </OpenRow>
              <OpenRow
                title={t("consultFormTitle")}
                meta={
                  consultForm.data
                    ? t("version", {
                        version: consultForm.data.version,
                        when: formatDateTime(consultForm.data.published_at),
                      })
                    : t("starterNotice")
                }
              >
                <ConsultFormEditor
                  orgSlug={slug}
                  locationId={current.id}
                  questions={(consultForm.data?.questions ?? []) as ConsultQuestion[]}
                />
              </OpenRow>
            </OpenRows>
          </TintBox>
          {showLog ? (
            <ListRows tone="cream" title={t("logTitle")} description={t("logBody")}>
              {!aal2 ? (
                <EmptyState title={t("mfaTitle")} />
              ) : log.error ? (
                <Alert tone="danger">{ts("loadFailed")}</Alert>
              ) : log.data?.length ? (
                log.data.map((row, i) => (
                  <ListRow
                    key={`${row.at}-${i}`}
                    // Some entries are about a whole booking, with no one appointment to open.
                    href={
                      row.appointment_id
                        ? `/app/${slug}/spa/appointments/${row.appointment_id}`
                        : undefined
                    }
                    title={t(`logActions.${row.action}` as never)}
                    meta={[formatDateTime(row.at), row.actor_name ?? "—"].join(" · ")}
                  />
                ))
              ) : (
                <EmptyState title={t("logEmpty")} />
              )}
            </ListRows>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
