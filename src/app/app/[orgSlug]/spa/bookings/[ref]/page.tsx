import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert, Badge } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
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
import { uuidSchema } from "@/core/schemas";
import { londonTime } from "@/modules/spa/diary";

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
  // Older notifications and items link by the booking's id: send them on to its reference.
  if (uuidSchema.safeParse(rawRef).success) {
    const { data } = await loaded(
      (await createClient())
        .from("spa_bookings")
        .select("ref")
        .eq("organisation_id", ws.organisation.id)
        .eq("id", rawRef)
        .maybeSingle(),
    );
    if (!data) notFound();
    redirect(`/app/${ws.organisation.slug}/spa/bookings/${data.ref}`);
  }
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
  const arrived = item.lines.filter((l) => l.status === "checked_in").length;
  // A request is accepted or declined side by side; otherwise ending a booking waits in its own row.
  const request = b.status === "requested";
  const isEnding = (s: string) => !request && (s === "cancelled" || s === "no_show");
  const onward = next.filter((s) => !isEnding(s));
  const ending = next.filter(isEnding);
  const canConfirm =
    canBook && b.status === "confirmed" && item.lines.some((l) => l.status === "booked");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={erased ? t("erasedGuest") : (b.guest_name ?? t("erasedGuest"))}
        description={[
          day ? formatDate(day) : null,
          b.ref,
          t("summary", {
            lines: item.lines.length,
            guests: b.party_size,
            total: formatPence(b.total_pence),
          }),
        ]
          .filter(Boolean)
          .join(" · ")}
        back={{
          href: day ? `${base}/bookings?date=${day}` : `${base}/bookings`,
          label: t("back"),
        }}
      />
      <div className="flex flex-wrap gap-x-4 gap-y-1">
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

      <ListRows title={t("lines")} count={item.lines.length} tone="mauve">
        {item.lines.map((l) => (
          <ListRow
            key={l.id}
            href={`${base}/appointments/${l.id}`}
            fullTitle
            phoneFit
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

      <TintBox heading="h2" tone="peach" title={t("details")}>
        <FactRows
          facts={[
            canBook && !erased && contact
              ? { label: t("email"), value: contact.guest_email ?? t("none") }
              : null,
            canBook && !erased && contact
              ? { label: t("phone"), value: contact.guest_phone ?? t("none") }
              : null,
            { label: t("stayRef"), value: b.guest_stay_ref ?? t("dayGuest") },
            { label: t("package"), value: item.packageName ?? t("none") },
            { label: t("payment"), value: t(`payments.${b.payment}`) },
            {
              label: t("total"),
              value: t("totalWithVat", {
                total: formatPence(b.total_pence),
                vat: formatPence(b.vat_pence),
              }),
            },
            { label: t("createdAt"), value: formatDateTime(b.created_at) },
            b.confirmed_at
              ? { label: tf("confirmedAt"), value: formatDateTime(b.confirmed_at) }
              : null,
            b.posted_to_room_at
              ? { label: t("postedAt"), value: formatDateTime(b.posted_to_room_at) }
              : null,
          ]}
        />
        <BoxBody>
          {canBook && contact ? (
            <div className="flex flex-col gap-2">
              <h3 className="font-bold">{t("notes")}</h3>
              <p className="text-sm whitespace-pre-line">{contact.notes ?? t("noNotes")}</p>
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <h3 className="font-bold">{tv("onBooking")}</h3>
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
          </div>
          <div className="flex flex-wrap items-start gap-2 empty:hidden">
            {canBook && onward.length ? (
              <BookingStatusButtons
                orgSlug={ws.organisation.slug}
                bookingId={b.id}
                arrived={arrived}
                statuses={onward}
                request={request}
              />
            ) : null}
            {canConfirm ? (
              <ConfirmButton
                orgSlug={ws.organisation.slug}
                bookingId={b.id}
                confirmed={Boolean(b.confirmed_at)}
              />
            ) : null}
          </div>
          {imported ? <p className="text-muted-foreground text-sm">{t("importedNote")}</p> : null}
          {canBook && roomCharge && b.status === "completed" && !b.posted_to_room_at ? (
            <div className="flex flex-col gap-2">
              <p className="text-muted-foreground text-sm">{t("postHint")}</p>
              <div>
                <MarkPostedButton orgSlug={ws.organisation.slug} bookingId={b.id} />
              </div>
            </div>
          ) : null}
        </BoxBody>
        {(canBook && ending.length) || canManage ? (
          <OpenRows className="rounded-none border-t">
            {canBook && ending.length ? (
              <OpenRow title={ending.includes("no_show") ? t("cancelMore") : t("cancelOnly")}>
                <BookingStatusButtons
                  orgSlug={ws.organisation.slug}
                  bookingId={b.id}
                  arrived={arrived}
                  statuses={ending}
                  request={false}
                />
              </OpenRow>
            ) : null}
            {canManage ? (
              <OpenRow title={t("guestData")} meta={t("guestDataMeta")}>
                <p className="text-muted-foreground pb-4 text-sm">{t("guestDataBody")}</p>
                <div className="grid gap-6 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <h3 className="font-bold">{t("exportTitle")}</h3>
                    <p className="text-muted-foreground text-sm">{t("exportBody")}</p>
                    <ExportButton
                      orgSlug={ws.organisation.slug}
                      kind="booking"
                      id={b.id}
                      fileName={`${b.ref}.json`}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <h3 className="font-bold">{t("eraseTitle")}</h3>
                    {erased ? (
                      <p className="text-muted-foreground text-sm">{t("alreadyErased")}</p>
                    ) : (
                      <>
                        <p className="text-muted-foreground text-sm">{t("eraseBody")}</p>
                        <EraseForm orgSlug={ws.organisation.slug} kind="booking" id={b.id} />
                      </>
                    )}
                  </div>
                </div>
              </OpenRow>
            ) : null}
          </OpenRows>
        ) : null}
      </TintBox>
    </div>
  );
}
