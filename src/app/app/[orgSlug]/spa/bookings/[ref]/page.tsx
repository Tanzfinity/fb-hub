import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CalendarDays, Gift } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { formatPence } from "@/core/money";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import {
  BOOKING_NEXT,
  BookingStatusButtons,
  EraseForm,
  MarkPostedButton,
  RestoreVoucherButton,
} from "@/modules/spa/components/booking-forms";
import {
  appointmentWord,
  bookingWord,
  isErasedGuest,
  isRoomCharge,
  WORD_TONE,
} from "@/modules/spa/booking";
import { ConfirmButton } from "@/modules/spa/components/confirm-button";
import { ExportButton } from "@/modules/spa/components/export-button";
import { loadBooking, loadSetupLists, loadTherapists } from "@/modules/spa/data";
import { londonTime } from "@/modules/spa/diary";
import { BookingPayment } from "@/modules/spa/online/components/booking-payment";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.bookings");
  return { title: t("pageTitle") };
}

const REF = /^SPA-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/;

/** One booking: its lines, guest, payment, voucher and notes, with status changes and guest data. */
export default async function SpaBookingPage({
  params,
}: PageProps<"/app/[orgSlug]/spa/bookings/[ref]">) {
  const { orgSlug, ref: rawRef } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  const ref = decodeURIComponent(rawRef).toUpperCase();
  if (!REF.test(ref)) notFound();
  const t = await getTranslations("spa.bookings");
  const ts = await getTranslations("spa");
  const tf = await getTranslations("spa.diaryForms");
  const tv = await getTranslations("spa.vouchers");
  const base = `/app/${ws.organisation.slug}/spa`;
  const supabase = await createClient();
  const canBook = can(ws, "spa.book");
  const item = await loadBooking(ws, supabase, ref, canBook);
  if (item === null) notFound();
  if (item === "failed") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={ref} back={{ href: `${base}/bookings`, label: t("back") }} />
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      </div>
    );
  }
  const b = item.booking;
  const [setup, staff] = await Promise.all([
    loadSetupLists(ws, supabase, b.location_id),
    loadTherapists(ws, supabase),
  ]);
  const treatmentName = new Map(setup.treatments.map((tr) => [tr.id, tr.name]));
  const roomName = new Map(setup.rooms.map((r) => [r.id, r.name]));
  const therapistName = new Map(staff.therapists.map((p) => [p.id, p.name]));
  const canManage = can(ws, "spa.manage");
  const first = item.lines[0];
  const day = first ? londonToday(new Date(first.starts_at)) : null;
  const imported = b.source === "import";
  const next = (BOOKING_NEXT[b.status] ?? []).filter(
    (s) => !imported || ["checked_in", "completed", "no_show"].includes(s),
  );
  const erased = isErasedGuest(b.guest_name);
  const roomCharge = isRoomCharge(b);
  const contact = item.contact;
  const word = bookingWord(b);
  const canConfirm =
    canBook && b.status === "confirmed" && item.lines.some((l) => l.status === "booked");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={[day ? formatDate(day) : null, b.ref].filter(Boolean).join(" · ")}
        title={erased ? t("erasedGuest") : (b.guest_name ?? t("erasedGuest"))}
        description={t("summary", {
          lines: item.lines.length,
          guests: b.party_size,
          total: formatPence(b.total_pence),
        })}
        back={{
          href: day ? `${base}/bookings?date=${day}` : `${base}/bookings`,
          label: t("back"),
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Badge tone={WORD_TONE[word]}>{tf(`statuses.${word}`)}</Badge>
        <Badge tone="neutral">{t(`sources.${b.source}`)}</Badge>
        {b.guest_cancelled_at ? <Badge tone="neutral">{t("guestCancelled")}</Badge> : null}
        {roomCharge ? (
          <Badge tone={b.posted_to_room_at ? "success" : "warning"}>
            {b.posted_to_room_at ? t("postedBadge") : t("notPostedBadge")}
          </Badge>
        ) : null}
      </div>
      {item.failed || setup.failed || staff.failed ? (
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      ) : null}

      <section aria-labelledby="spa-lines" className="flex flex-col gap-3">
        <SectionHeading id="spa-lines" title={t("lines")} count={item.lines.length} />
        <ListRows label={t("lines")}>
          {item.lines.map((l) => (
            <ListRow
              key={l.id}
              href={`${base}/appointments/${l.id}`}
              icon={CalendarDays}
              tone={l.status === "cancelled" || l.status === "no_show" ? "neutral" : "accent"}
              title={`${londonTime(l.starts_at)}–${londonTime(l.ends_at)} · ${
                treatmentName.get(l.treatment_id ?? "") ?? t("unknownTreatment")
              }`}
              meta={[
                l.guest_label,
                l.therapist_id ? therapistName.get(l.therapist_id) : t("noTherapist"),
                l.room_id ? roomName.get(l.room_id) : null,
                l.price_pence !== null ? formatPence(l.price_pence) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              status={{
                tone: WORD_TONE[appointmentWord(l.status, b.confirmed_at)],
                label: tf(`statuses.${appointmentWord(l.status, b.confirmed_at)}`),
              }}
            />
          ))}
        </ListRows>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("details")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm break-words">
              {canBook && !erased && contact ? (
                <>
                  <dt className="text-muted-foreground">{t("email")}</dt>
                  <dd className="min-w-0">{contact.guest_email ?? t("none")}</dd>
                  <dt className="text-muted-foreground">{t("phone")}</dt>
                  <dd>{contact.guest_phone ?? t("none")}</dd>
                </>
              ) : null}
              <dt className="text-muted-foreground">{t("stayRef")}</dt>
              <dd>{b.guest_stay_ref ?? t("dayGuest")}</dd>
              <dt className="text-muted-foreground">{t("package")}</dt>
              <dd>{item.packageName ?? t("none")}</dd>
              <dt className="text-muted-foreground">{t("payment")}</dt>
              <dd>
                {item.payments.some((p) => p.kind === "deposit" || p.kind === "full")
                  ? t("payments.online")
                  : t(`payments.${b.payment}`)}
              </dd>
              <dt className="text-muted-foreground">{t("total")}</dt>
              <dd>
                {t("totalWithVat", {
                  total: formatPence(b.total_pence),
                  vat: formatPence(b.vat_pence),
                })}
              </dd>
              <dt className="text-muted-foreground">{t("createdAt")}</dt>
              <dd>{formatDateTime(b.created_at)}</dd>
              {b.confirmed_at ? (
                <>
                  <dt className="text-muted-foreground">{tf("confirmedAt")}</dt>
                  <dd>{formatDateTime(b.confirmed_at)}</dd>
                </>
              ) : null}
              {b.posted_to_room_at ? (
                <>
                  <dt className="text-muted-foreground">{t("postedAt")}</dt>
                  <dd>{formatDateTime(b.posted_to_room_at)}</dd>
                </>
              ) : null}
            </dl>
            {canBook && contact ? (
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">{t("notes")}</h3>
                <p className="text-sm whitespace-pre-line">{contact.notes ?? t("noNotes")}</p>
              </div>
            ) : null}
            {canConfirm ? (
              <ConfirmButton
                orgSlug={ws.organisation.slug}
                bookingId={b.id}
                confirmed={Boolean(b.confirmed_at)}
              />
            ) : null}
            {canBook && next.length ? (
              <BookingStatusButtons
                orgSlug={ws.organisation.slug}
                bookingId={b.id}
                arrived={item.lines.filter((l) => l.status === "checked_in").length}
                statuses={next}
                request={b.status === "requested"}
                paidOnline={item.payments.length > 0}
              />
            ) : null}
            {imported ? <p className="text-muted-foreground text-sm">{t("importedNote")}</p> : null}
            {canBook && roomCharge && b.status === "completed" && !b.posted_to_room_at ? (
              <div className="flex flex-col gap-2">
                <p className="text-muted-foreground text-sm">{t("postHint")}</p>
                <div>
                  <MarkPostedButton orgSlug={ws.organisation.slug} bookingId={b.id} />
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <BookingPayment
          orgSlug={ws.organisation.slug}
          booking={b}
          payments={item.payments}
          visitStarted={item.visitStarted}
          canCharge={can(ws, "spa.charge")}
        />

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Gift className="text-accent-text size-5" aria-hidden />
              {tv("onBooking")}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {item.voucher ? (
              <>
                <p className="text-sm">
                  {tv("onBookingBody", {
                    code: item.voucher.code,
                    balance: formatPence(item.voucher.balance_pence),
                    expires: formatDate(item.voucher.expires_on),
                  })}
                </p>
                {item.redemptions.length ? (
                  <ul className="text-muted-foreground flex flex-col gap-1 text-sm">
                    {item.redemptions.map((r) => (
                      <li key={r.id}>
                        {tv(`reasons.${r.reason}`, {
                          amount: formatPence(Math.abs(r.amount_pence)),
                          when: formatDateTime(r.created_at),
                        })}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {canManage && b.status === "no_show" ? (
                  <RestoreVoucherButton orgSlug={ws.organisation.slug} bookingId={b.id} />
                ) : null}
              </>
            ) : (
              <p className="text-muted-foreground text-sm">{tv("noneOnBooking")}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("guestData")}</CardTitle>
            <CardDescription>{t("guestDataBody")}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t("exportTitle")}</h3>
              <p className="text-muted-foreground text-sm">{t("exportBody")}</p>
              <ExportButton
                orgSlug={ws.organisation.slug}
                kind="booking"
                id={b.id}
                fileName={`${b.ref}.json`}
              />
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t("eraseTitle")}</h3>
              {erased ? (
                <p className="text-muted-foreground text-sm">{t("alreadyErased")}</p>
              ) : (
                <>
                  <p className="text-muted-foreground text-sm">{t("eraseBody")}</p>
                  <EraseForm orgSlug={ws.organisation.slug} kind="booking" id={b.id} />
                </>
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
