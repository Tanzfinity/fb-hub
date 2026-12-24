import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { History, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { appointmentWord, WORD_TONE } from "@/modules/spa/booking";
import { EraseForm } from "@/modules/spa/components/booking-forms";
import { ConfirmButton } from "@/modules/spa/components/confirm-button";
import { ConsultPanel } from "@/modules/spa/components/consult-panel";
import { ExportButton } from "@/modules/spa/components/export-button";
import {
  AssignImportForm,
  ConsentForm,
  MoveForm,
  StatusButtons,
} from "@/modules/spa/components/forms";
import { loadAppointment, loadBookingOf, loadSetupLists, loadTherapists } from "@/modules/spa/data";
import { londonTime } from "@/modules/spa/diary";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.appointment");
  return { title: t("title") };
}

/** What can follow each status (the database enforces the same rules). */
const NEXT: Record<string, string[]> = {
  booked: ["checked_in", "no_show", "cancelled"],
  checked_in: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
  no_show: [],
};

/** One appointment (board Spa 2): details, consent, the protected consultation. */
export default async function SpaAppointmentPage({
  params,
}: PageProps<"/app/[orgSlug]/spa/appointments/[id]">) {
  const { orgSlug, id } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const t = await getTranslations("spa.appointment");
  const ts = await getTranslations("spa");
  const tf = await getTranslations("spa.diaryForms");
  const tv = t as unknown as (key: string, values?: Record<string, string>) => string;
  const base = `/app/${ws.organisation.slug}/spa`;
  const supabase = await createClient();
  const item = await loadAppointment(ws, supabase, id);
  if (!item) notFound();
  if (item === "failed") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} back={{ href: `${base}/diary`, label: t("back") }} />
        <Alert tone="danger">{t("loadFailed")}</Alert>
      </div>
    );
  }
  const a = item.appointment;
  const canBook = can(ws, "spa.book");
  const [setup, staff, header] = await Promise.all([
    canBook ? loadSetupLists(ws, supabase, a.location_id) : Promise.resolve(null),
    canBook ? loadTherapists(ws, supabase) : Promise.resolve(null),
    loadBookingOf(ws, supabase, a.booking_id),
  ]);
  const booking = header.booking;
  const word = appointmentWord(a.status, booking?.confirmed_at);
  const rooms = (setup?.rooms ?? []).filter((r) => !r.archived_at);
  const therapists = staff?.therapists ?? [];
  // Without both lists there is nothing to choose from, so the forms give way to the load error.
  const choicesFailed = Boolean(setup?.roomsFailed || staff?.failed);
  const imported = a.source === "integration";
  const latestConsent = item.consents[0] ?? null;
  const consentGiven = Boolean(latestConsent?.given);
  const needsConsult = Boolean(item.treatment?.needs_consultation);
  const consultUnknown = item.consultStatus === "unknown";
  const canConsult = can(ws, "spa.consult");
  const aal2 = ws.user.aal === "aal2";
  const day = londonToday(new Date(a.starts_at));
  const STATUS = ["booked", "checked_in", "completed", "cancelled", "no_show"];
  const statusName = (v: string | null) =>
    v && STATUS.includes(v) ? ts(`statusNames.${v}` as never) : (v ?? "");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`${formatDate(day)} · ${londonTime(a.starts_at)}–${londonTime(a.ends_at)}`}
        title={a.guest_name ?? t("importedGuest")}
        description={
          item.treatmentFailed
            ? t("treatmentLoadFailed")
            : (item.treatment?.name ?? t("needsMapping", { code: a.unmapped_code ?? "" }))
        }
        back={{ href: `${base}/diary?date=${day}`, label: t("back") }}
      />

      <div className="flex flex-wrap gap-2">
        {header.failed ? null : <Badge tone={WORD_TONE[word]}>{tf(`statuses.${word}`)}</Badge>}
        {imported ? <Badge tone="info">{t("imported")}</Badge> : null}
        {a.clash ? <Badge tone="danger">{t("clash")}</Badge> : null}
      </div>
      {header.failed ? <Alert tone="danger">{ts("loadFailed")}</Alert> : null}
      {a.clash ? <Alert tone="danger">{t("clashBody")}</Alert> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("details")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">{t("therapist")}</dt>
              <dd>{item.failed.therapist ? t("notLoaded") : (item.therapistName ?? t("none"))}</dd>
              <dt className="text-muted-foreground">{t("room")}</dt>
              <dd>{item.failed.room ? t("notLoaded") : (item.room?.name ?? t("none"))}</dd>
              <dt className="text-muted-foreground">{t("stayRef")}</dt>
              <dd>{a.guest_stay_ref ?? t("dayGuest")}</dd>
              {header.failed ? (
                <>
                  <dt className="text-muted-foreground">{t("booking")}</dt>
                  <dd>{t("notLoaded")}</dd>
                </>
              ) : booking ? (
                <>
                  <dt className="text-muted-foreground">{t("booking")}</dt>
                  <dd>
                    <Link
                      href={`${base}/bookings/${booking.ref}`}
                      className="text-accent-text font-semibold"
                    >
                      {booking.ref}
                    </Link>
                  </dd>
                </>
              ) : null}
              {booking?.confirmed_at ? (
                <>
                  <dt className="text-muted-foreground">{tf("confirmedAt")}</dt>
                  <dd>{formatDateTime(booking.confirmed_at)}</dd>
                </>
              ) : null}
            </dl>
            {canBook && a.status === "booked" && booking?.status === "confirmed" ? (
              <ConfirmButton
                orgSlug={ws.organisation.slug}
                bookingId={booking.id}
                confirmed={Boolean(booking.confirmed_at)}
              />
            ) : null}
            {canBook && !imported ? (
              <StatusButtons
                orgSlug={ws.organisation.slug}
                appointmentId={a.id}
                status={a.status}
                statuses={NEXT[a.status] ?? []}
              />
            ) : null}
            {imported ? (
              <p className="text-muted-foreground text-sm">{t("importedReadOnly")}</p>
            ) : null}
            {choicesFailed && (imported ? !a.therapist_id || !a.room_id : a.status === "booked") ? (
              <Alert tone="danger">{ts("loadFailed")}</Alert>
            ) : null}
            {canBook && !choicesFailed && imported && (!a.therapist_id || !a.room_id) ? (
              <AssignImportForm
                orgSlug={ws.organisation.slug}
                appointmentId={a.id}
                therapistId={a.therapist_id}
                roomId={a.room_id}
                therapists={therapists}
                rooms={rooms}
              />
            ) : null}
            {canBook &&
            !choicesFailed &&
            !imported &&
            a.status === "booked" &&
            therapists.length &&
            rooms.length ? (
              <details>
                <summary className="text-accent-text min-h-11 cursor-pointer content-center text-sm font-semibold">
                  {t("moveTitle")}
                </summary>
                <div className="pt-3">
                  <MoveForm
                    orgSlug={ws.organisation.slug}
                    appointmentId={a.id}
                    values={{
                      therapistId: a.therapist_id,
                      roomId: a.room_id,
                      date: day,
                      start: londonTime(a.starts_at),
                      startsAt: a.starts_at,
                    }}
                    therapists={therapists}
                    rooms={rooms}
                  />
                </div>
              </details>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("consentTitle")}</CardTitle>
            {item.failed.consentForm ? null : (
              <CardDescription>
                {item.consentForm
                  ? t("consentForm", {
                      title: item.consentForm.title,
                      version: item.consentForm.version,
                    })
                  : t("noConsentForm")}
              </CardDescription>
            )}
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {item.failed.consentForm ? (
              <Alert tone="danger">{t("consentFormLoadFailed")}</Alert>
            ) : null}
            {item.failed.consents ? (
              <Alert tone="danger">{t("consentsLoadFailed")}</Alert>
            ) : (
              <p className="text-sm">
                {latestConsent
                  ? t(latestConsent.given ? "consentGiven" : "consentWithdrawnAt", {
                      when: formatDateTime(latestConsent.recorded_at),
                      who: item.failed.names
                        ? t("nameNotLoaded")
                        : (item.names.get(latestConsent.recorded_by ?? "") ?? "—"),
                    })
                  : t("consentMissing")}
              </p>
            )}
            {canBook && item.consentForm && !item.failed.consents ? (
              <ConsentForm
                orgSlug={ws.organisation.slug}
                appointmentId={a.id}
                given={consentGiven}
              />
            ) : null}
          </CardContent>
        </Card>
      </div>

      {needsConsult || consultUnknown ? (
        <Card id="consultation" className="scroll-mt-24">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="text-accent-text size-5" aria-hidden />
              {t("consultTitle")}
            </CardTitle>
            <CardDescription>{t("consultBody")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {consultUnknown ? (
              <Alert tone="danger">{ts("consultStatus.unknown")}</Alert>
            ) : (
              <p className="text-sm">
                <span className="font-semibold">{t("othersSee")}</span>{" "}
                {ts(`consultStatus.${item.consultStatus}`)}
              </p>
            )}
            {item.failed.settings ? (
              <Alert tone="danger">{t("settingsLoadFailed")}</Alert>
            ) : !item.consultEnabled ? (
              <Alert tone="warning">{t("dpiaNotice")}</Alert>
            ) : null}
            {item.failed.questions ? <Alert tone="danger">{t("questionsLoadFailed")}</Alert> : null}
            {canConsult ? (
              item.failed.settings || item.failed.questions ? null : aal2 ? (
                <ConsultPanel
                  orgSlug={ws.organisation.slug}
                  appointmentId={a.id}
                  idleMinutes={item.idleMinutes}
                  enabled={item.consultEnabled}
                />
              ) : (
                <MfaRequired
                  next={`${base}/appointments/${a.id}`}
                  title={t("mfaTitle")}
                  hints={{ verify: t("mfaVerify"), setup: t("mfaSetup") }}
                />
              )
            ) : (
              <p className="text-muted-foreground text-sm">{t("consultNoAccess")}</p>
            )}
            {canConsult &&
            aal2 &&
            (item.consultStatus === "entered" || item.consultStatus === "decided") ? (
              <div className="border-border grid gap-6 border-t pt-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">{t("consultExportTitle")}</h3>
                  <p className="text-muted-foreground text-sm">{t("consultExportBody")}</p>
                  <ExportButton
                    orgSlug={ws.organisation.slug}
                    kind="consultation"
                    id={a.id}
                    fileName={`consultation-${a.id.slice(0, 8)}.json`}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">{t("consultEraseTitle")}</h3>
                  <p className="text-muted-foreground text-sm">{t("consultEraseBody")}</p>
                  <EraseForm orgSlug={ws.organisation.slug} kind="consultation" id={a.id} />
                </div>
              </div>
            ) : null}
            <p className="text-muted-foreground text-xs">{t("logged")}</p>
          </CardContent>
        </Card>
      ) : null}

      <section aria-labelledby="spa-history" className="flex flex-col gap-3">
        <SectionHeading
          id="spa-history"
          title={t("history")}
          count={item.failed.history ? null : item.events.length}
        />
        {item.failed.history ? (
          <Alert tone="danger">{t("historyLoadFailed")}</Alert>
        ) : (
          <ListRows label={t("history")}>
            {item.events.map((e) => (
              <ListRow
                key={e.id}
                icon={History}
                tone="neutral"
                title={
                  e.kind === "consent"
                    ? t(e.to_value === "given" ? "events.consentGiven" : "events.consentWithdrawn")
                    : e.kind === "confirmed" || e.kind === "unconfirmed"
                      ? tf(`events.${e.kind}`)
                      : tv(`events.${e.kind}`, {
                          from:
                            e.kind === "status" ? statusName(e.from_value) : (e.from_value ?? ""),
                          to: e.kind === "status" ? statusName(e.to_value) : (e.to_value ?? ""),
                        })
                }
                meta={[
                  formatDateTime(e.at),
                  e.actor_id
                    ? item.failed.names
                      ? t("nameNotLoaded")
                      : item.names.get(e.actor_id)
                    : t("bookingSystem"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            ))}
          </ListRows>
        )}
      </section>
    </div>
  );
}
