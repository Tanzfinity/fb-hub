import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CalendarDays, Globe, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, formatLongDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { BOOKING_WORDS, bookingWord, WORD_TONE } from "@/modules/spa/booking";
import { BookingStatusButtons } from "@/modules/spa/components/booking-forms";
import { ConfirmButton } from "@/modules/spa/components/confirm-button";
import {
  loadBookingsForDay,
  loadRequests,
  loadSetupLists,
  REQUESTS_SHOWN,
} from "@/modules/spa/data";
import { londonTime } from "@/modules/spa/diary";
import { dateSchema } from "@/modules/spa/schemas";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.bookings");
  return { title: t("title") };
}

const SOURCES = ["desk", "phone", "online", "import"] as const;

/** Bookings on a day at the current property, filtered by status and source. No contact details. */
export default async function SpaBookingsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/spa/bookings">) {
  const [{ orgSlug }, sp] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  const t = await getTranslations("spa.bookings");
  const ts = await getTranslations("spa");
  const tf = await getTranslations("spa.diaryForms");
  const canBook = can(ws, "spa.book");
  const base = `/app/${ws.organisation.slug}/spa`;
  const today = londonToday();
  const date = dateSchema.safeParse(sp.date).success ? String(sp.date) : today;
  const status = BOOKING_WORDS.find((w) => w === sp.status);
  const source = (SOURCES as readonly string[]).includes(String(sp.source))
    ? String(sp.source)
    : "";
  const href = (d: string) =>
    `${base}/bookings?${new URLSearchParams({ date: d, ...(status && { status }), ...(source && { source }) })}`;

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
  const [list, setup, requests] = await Promise.all([
    loadBookingsForDay(ws, supabase, current.id, date, { status, source }),
    loadSetupLists(ws, supabase, current.id),
    loadRequests(ws, supabase, current.id),
  ]);
  const treatmentName = new Map(setup.treatments.map((tr) => [tr.id, tr.name]));
  const failed = list.failed || setup.failed;
  const linkClass = "text-accent-text min-h-11 content-center font-semibold sm:min-h-0";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date(`${date}T12:00:00Z`))} · ${current.name}`}
        title={t("title")}
        description={t("description")}
      />
      <SpaTabs ws={ws} />

      {requests.failed ? (
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      ) : requests.bookings.length ? (
        <section aria-labelledby="spa-requests" className="flex flex-col gap-3">
          <SectionHeading
            id="spa-requests"
            title={t("requestsTitle")}
            description={t("requestsBody")}
            count={requests.bookings.length}
          />
          <ListRows label={t("requestsTitle")}>
            {requests.bookings.slice(0, REQUESTS_SHOWN).map((b) => {
              const guest = b.guest_name ?? t("erasedGuest");
              const first = b.lines[0];
              return (
                <li key={b.id} className="flex flex-col sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <ListRow
                      href={`${base}/bookings/${b.ref}`}
                      icon={Globe}
                      tone="warning"
                      title={[
                        first
                          ? `${formatDate(londonToday(new Date(first.starts_at)))} ${londonTime(first.starts_at)}`
                          : null,
                        guest,
                        b.ref,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      meta={[
                        [
                          ...new Set(
                            b.lines.map((l) => treatmentName.get(l.treatment_id ?? "") ?? ""),
                          ),
                        ]
                          .filter(Boolean)
                          .join(", "),
                        t("guests", { count: b.party_size }),
                        formatPence(b.total_pence),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    />
                  </div>
                  {canBook ? (
                    <div className="px-4 pb-3 sm:py-3 sm:pl-0">
                      <BookingStatusButtons
                        orgSlug={ws.organisation.slug}
                        bookingId={b.id}
                        arrived={0}
                        statuses={["confirmed", "cancelled"]}
                        request
                        name={`${guest}, ${b.ref}`}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ListRows>
          {requests.bookings.length > REQUESTS_SHOWN ? (
            <p className="text-muted-foreground text-sm">
              {t("requestsMore", { count: REQUESTS_SHOWN })}
            </p>
          ) : null}
        </section>
      ) : null}

      <form method="get" className="grid gap-4 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
        <Field id="spa-bk-date" label={t("date")}>
          <Input name="date" type="date" defaultValue={date} required />
        </Field>
        <Field id="spa-bk-status" label={t("status")}>
          <Select name="status" defaultValue={status ?? ""}>
            <option value="">{t("allStatuses")}</option>
            {BOOKING_WORDS.map((s) => (
              <option key={s} value={s}>
                {tf(`statuses.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="spa-bk-source" label={t("source")}>
          <Select name="source" defaultValue={source}>
            <option value="">{t("allSources")}</option>
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {t(`sources.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" variant="secondary" size="md">
          {t("show")}
        </Button>
      </form>
      <nav aria-label={t("dateNav")} className="flex flex-wrap items-center gap-4 text-sm">
        <Link className={linkClass} href={href(addDays(date, -1))}>
          {t("prevDay")}
        </Link>
        <Link className={linkClass} href={href(today)}>
          {t("today")}
        </Link>
        <Link className={linkClass} href={href(addDays(date, 1))}>
          {t("nextDay")}
        </Link>
      </nav>

      <section aria-labelledby="spa-bookings" className="flex flex-col gap-3">
        <SectionHeading
          id="spa-bookings"
          title={t("listTitle")}
          count={failed ? undefined : list.bookings.length}
        />
        {failed ? (
          <Alert tone="danger">{ts("loadFailed")}</Alert>
        ) : list.bookings.length ? (
          <ListRows label={t("listTitle")}>
            {list.bookings.map((b) => {
              const word = bookingWord(b);
              const guest = b.guest_name ?? t("erasedGuest");
              const canConfirm =
                canBook && b.status === "confirmed" && b.lines.some((l) => l.status === "booked");
              return (
                <li key={b.id} className="flex flex-col sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <ListRow
                      href={`${base}/bookings/${b.ref}`}
                      icon={CalendarDays}
                      tone={
                        b.status === "cancelled" || b.status === "no_show" ? "neutral" : "accent"
                      }
                      title={`${b.lines[0] ? londonTime(b.lines[0].starts_at) : ""} · ${guest} · ${b.ref}`}
                      meta={[
                        [
                          ...new Set(
                            b.lines.map((l) => treatmentName.get(l.treatment_id ?? "") ?? ""),
                          ),
                        ]
                          .filter(Boolean)
                          .join(", "),
                        t("guests", { count: b.party_size }),
                        t(`sources.${b.source}`),
                        b.guest_cancelled_at ? t("guestCancelled") : null,
                        formatPence(b.total_pence),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      status={{ tone: WORD_TONE[word], label: tf(`statuses.${word}`) }}
                    />
                  </div>
                  {canConfirm ? (
                    <ConfirmButton
                      orgSlug={ws.organisation.slug}
                      bookingId={b.id}
                      confirmed={Boolean(b.confirmed_at)}
                      name={`${guest}, ${b.ref}`}
                      size="sm"
                      className="px-4 pb-3 sm:py-3 sm:pl-0"
                    />
                  ) : null}
                </li>
              );
            })}
          </ListRows>
        ) : (
          <EmptyState icon={CalendarDays} title={t("emptyTitle")} body={t("emptyBody")} />
        )}
      </section>
    </div>
  );
}
