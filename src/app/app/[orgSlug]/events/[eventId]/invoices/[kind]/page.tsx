import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { uuidSchema } from "@/core/schemas";
import { formatDate, londonToday } from "@/core/time";
import { rateText } from "@/modules/events/documents/draft";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { InvoiceEditor } from "@/modules/events/invoices/components/invoice-editor";
import {
  loadAgreed,
  loadBookingInvoices,
  loadCredits,
  loadInvoice,
  loadInvoiceDrafts,
  loadInvoiceSettings,
} from "@/modules/events/invoices/data";
import {
  creditDraft,
  finalDraft,
  fromContent,
  leftPerRate,
  partDraft,
} from "@/modules/events/invoices/draft";
import { bookingForInvoices } from "@/modules/events/invoices/invoice-page";
import { isInvoiceKind } from "@/modules/events/invoices/types";

type Props = PageProps<"/app/[orgSlug]/events/[eventId]/invoices/[kind]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { kind } = await params;
  const t = await getTranslations("events.invoices");
  return { title: isInvoiceKind(kind) ? t(`write.${kind}`) : t("title") };
}

/** Writing an invoice from what was agreed, or a credit note for one that was issued (`?of=`). */
export default async function WriteInvoicePage({ params, searchParams }: Props) {
  const { orgSlug, eventId, kind } = await params;
  if (!isInvoiceKind(kind)) notFound();
  const p = await bookingForInvoices(orgSlug, eventId);
  const t = await getTranslations("events.invoices");
  const title = t(`write.${kind}`);
  if (p.limited) return <EventsLimitPage title={title} back={p.tab} failed={p.failed} />;

  const { drafts, failed: draftsFailed } = await loadInvoiceDrafts(p.supabase, p.org, eventId);
  const saved = drafts.find((d) => d.kind === kind);
  const asked = uuidSchema.safeParse((await searchParams).of);
  const creditOf = kind === "credit" ? (asked.data ?? saved?.content.credits ?? null) : null;
  if (kind === "credit" && !creditOf && !draftsFailed) redirect(p.tab);
  const original = creditOf ? await loadInvoice(p.supabase, p.org, creditOf) : null;
  if (creditOf && (!original || original.event_id !== eventId || original.kind === "credit"))
    notFound();
  // A credit note belongs to the property, the series and the VAT of the invoice it corrects.
  const location = original?.location_id ?? p.event.location_id;
  const own = saved && saved.content.credits === creditOf ? saved : null;
  const [settings, agreed, issued, credits] = await Promise.all([
    loadInvoiceSettings(p.supabase, p.org, location),
    loadAgreed(p.supabase, p.org, eventId),
    loadBookingInvoices(p.supabase, p.org, eventId),
    original ? loadCredits(p.supabase, p.org, original.id) : null,
  ]);
  const left = original
    ? leftPerRate(
        original.content.rates,
        (credits?.credits ?? []).map((c) => c.rates),
      )
    : [];
  const source = { agreed: agreed.agreed, details: p.details };
  const start = own
    ? fromContent(own.content)
    : original
      ? creditDraft({
          original: original.content,
          left,
          whole: !original.content.taken_off.length && !credits?.credits.length,
          name: (bp) =>
            t(original.content.vat ? "creditLineVat" : "creditLine", {
              event: original.content.event.title.slice(0, 70),
              date: formatDate(original.content.event.starts_at),
              rate: bp === null ? t("view.noVat") : t("rateVat", { rate: rateText(bp) }),
            }),
        })
      : kind === "final"
        ? finalDraft({ ...source, finalGuests: p.event.final_guests })
        : partDraft(kind === "interim" ? "interim" : "deposit", {
            ...source,
            name: t(`tab.write.${kind === "interim" ? "interim" : "deposit"}`),
            event: p.event.title,
            issued: issued.invoices.filter((i) => i.kind === "interim" && i.stands).length,
            today: londonToday(),
          });
  const failed =
    draftsFailed || settings.failed || agreed.failed || issued.failed || credits?.failed;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{
          href: original ? `${p.events}/invoices/${original.id}` : p.tab,
          label: original?.number ?? p.event.title,
        }}
        keepBack
        title={title}
      />
      {failed ? (
        <Alert tone="danger">{t("loadError")}</Alert>
      ) : !settings.settings ? (
        <Alert live={false}>
          <p>{t("setUpFirst")}</p>
          <Button asChild size="sm" className="mt-3">
            <Link href={`${p.events}/settings/invoices?at=${location}`}>{t("setUp")}</Link>
          </Button>
        </Alert>
      ) : original && !left.length ? (
        <Alert live={false}>{t("nothingLeft")}</Alert>
      ) : (
        <>
          {original ? (
            <Alert live={false}>{t("creditOf", { number: original.number })}</Alert>
          ) : own ? null : (
            <Alert live={false}>
              {t(`fromAgreed.${agreed.kind ?? "none"}`)}
              {kind === "final" ? ` ${t("takenOff")}` : ""}
            </Alert>
          )}
          {original && saved && !own ? (
            <Alert tone="warning" live={false}>
              {t("creditReplaces")}
            </Alert>
          ) : null}
          <InvoiceEditor
            key={own?.updatedAt ?? creditOf ?? "new"}
            orgSlug={p.ws.organisation.slug}
            eventId={eventId}
            kind={kind}
            start={start}
            seen={saved?.updatedAt ?? null}
            credits={creditOf}
            vatRegistered={
              original ? Boolean(original.content.vat) : Boolean(settings.settings.vat_number)
            }
            paymentDays={settings.settings.payment_days}
          />
        </>
      )}
    </div>
  );
}
