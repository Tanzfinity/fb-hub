import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CalendarDays, Sparkles } from "lucide-react";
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
import { getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatLongDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { BOOKING_STATUSES } from "@/modules/spa/booking";
import { loadBookingsForDay, loadSetupLists } from "@/modules/spa/data";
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
  const base = `/app/${ws.organisation.slug}/spa`;
  const today = londonToday();
  const date = dateSchema.safeParse(sp.date).success ? String(sp.date) : today;
  const status = (BOOKING_STATUSES as readonly string[]).includes(String(sp.status))
    ? String(sp.status)
    : "";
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
  const [list, setup] = await Promise.all([
    loadBookingsForDay(ws, supabase, current.id, date, { status, source }),
    loadSetupLists(ws, supabase, current.id),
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

      <form method="get" className="grid gap-4 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
        <Field id="spa-bk-date" label={t("date")}>
          <Input name="date" type="date" defaultValue={date} required />
        </Field>
        <Field id="spa-bk-status" label={t("status")}>
          <Select name="status" defaultValue={status}>
            <option value="">{t("allStatuses")}</option>
            {BOOKING_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`statuses.${s}`)}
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
            {list.bookings.map((b) => (
              <ListRow
                key={b.id}
                href={`${base}/bookings/${b.ref}`}
                icon={CalendarDays}
                tone={b.status === "cancelled" || b.status === "no_show" ? "neutral" : "accent"}
                title={`${b.lines[0] ? londonTime(b.lines[0].starts_at) : ""} · ${b.guest_name ?? t("erasedGuest")} · ${b.ref}`}
                meta={[
                  [...new Set(b.lines.map((l) => treatmentName.get(l.treatment_id ?? "") ?? ""))]
                    .filter(Boolean)
                    .join(", "),
                  t("guests", { count: b.party_size }),
                  t(`sources.${b.source}`),
                  formatPence(b.total_pence),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                status={{
                  tone:
                    b.status === "cancelled" || b.status === "no_show"
                      ? "neutral"
                      : b.status === "requested"
                        ? "warning"
                        : "success",
                  label: t(`statuses.${b.status}`),
                }}
              />
            ))}
          </ListRows>
        ) : (
          <EmptyState icon={CalendarDays} title={t("emptyTitle")} body={t("emptyBody")} />
        )}
      </section>
    </div>
  );
}
