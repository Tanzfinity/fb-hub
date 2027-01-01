import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Alert, Badge } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { departmentCover } from "@/core/department-kind";
import { formatPence } from "@/core/money";
import { listPeopleEver } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { eventsWorkspace } from "@/modules/events/access";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { PrintButton } from "@/modules/events/components/print-button";
import { InvoiceView } from "@/modules/events/invoices/components/invoice-view";
import { KeptBox } from "@/modules/events/invoices/components/kept-box";
import { PaymentsBox } from "@/modules/events/invoices/components/payments-box";
import {
  loadBookingInvoices,
  loadCredits,
  loadDepositAnswers,
  loadInvoice,
  loadPayments,
} from "@/modules/events/invoices/data";
import { INVOICE_TONE } from "@/modules/events/invoices/types";

type Props = PageProps<"/app/[orgSlug]/events/invoices/[invoiceId]">;

/** The number is the page's title, so a saved PDF gets it as its file name. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { orgSlug, invoiceId } = await params;
  const t = await getTranslations("events.invoices");
  if (!uuidSchema.safeParse(invoiceId).success) return { title: t("title") };
  const ws = await getWorkspace(orgSlug);
  const { data } = await loaded(
    (await createClient())
      .from("ev_invoices")
      .select("number")
      .eq("organisation_id", ws.organisation.id)
      .eq("id", invoiceId)
      .maybeSingle(),
  );
  return { title: data?.number ?? t("title") };
}

/** One invoice as it was issued, what is still owed, its payments and its credit notes. */
export default async function InvoicePage({ params, searchParams }: Props) {
  const [{ orgSlug, invoiceId }, query] = await Promise.all([params, searchParams]);
  if (!uuidSchema.safeParse(invoiceId).success) notFound();
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  requirePermission(ws, "events.invoices");
  const org = ws.organisation.id;
  const events = `/app/${ws.organisation.slug}/events`;
  const supabase = await createClient();
  const [t, cover, invoice] = await Promise.all([
    getTranslations("events.invoices"),
    departmentCover(ws),
    loadInvoice(supabase, org, invoiceId),
  ]);
  if (!invoice) {
    // The database shows it to nobody outside the events team: say why instead of "not found".
    if (eventsWorkspace(ws, cover, null).limited)
      return <EventsLimitPage title={t("title")} back={events} failed={cover.failed} />;
    notFound();
  }
  const [booking, credits, payments, answers, people] = await Promise.all([
    loadBookingInvoices(supabase, org, invoice.event_id),
    loadCredits(supabase, org, invoice.id),
    loadPayments(supabase, org, invoice.id),
    loadDepositAnswers(supabase, org, invoice.id),
    listPeopleEver(ws),
  ]);
  const now = booking.invoices.find((i) => i.invoice_id === invoice.id);
  const failed = booking.failed || credits.failed || payments.failed || answers.failed || !now;
  const credit = invoice.kind === "credit";
  const balance = now?.balance_pence ?? 0;
  const credited = credits.credits.reduce((s, c) => s + c.total_pence, 0);
  const paid = invoice.total_pence - credited - balance;
  const finalStands = booking.invoices.some((i) => i.kind === "final" && i.stands);
  const tookOff = finalStands && (invoice.kind === "deposit" || invoice.kind === "interim");
  return (
    <div className="flex flex-col gap-6">
      <div className="print:hidden">
        <PageHeader
          back={{ href: `${events}/invoices`, label: t("title") }}
          keepBack
          title={t("numbered", { kind: t(`kinds.${invoice.kind}`), number: invoice.number })}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="secondary">
                <Link href={`${events}/${invoice.event_id}?tab=invoices`}>{t("booking")}</Link>
              </Button>
              <PrintButton label={t("print")} />
            </div>
          }
        />
      </div>
      {query.issued ? (
        <Alert tone="success" className="print:hidden">
          {t("issued", { number: invoice.number })}
        </Alert>
      ) : null}
      {failed ? (
        <Alert tone="danger" className="print:hidden">
          {t("loadError")}
        </Alert>
      ) : credit ? null : (
        <>
          <TintBox
            heading="h2"
            tone="peach"
            title={t("money.title")}
            action={<Badge tone={INVOICE_TONE[now.state]}>{t(`states.${now.state}`)}</Badge>}
            className="print:hidden"
          >
            <FactRows
              facts={[
                { label: t("money.total"), value: formatPence(invoice.total_pence) },
                credited ? { label: t("money.credited"), value: formatPence(credited) } : null,
                { label: t("money.paid"), value: formatPence(paid) },
                {
                  label: t(balance < 0 ? "money.refund" : "money.balance"),
                  value: formatPence(Math.abs(balance)),
                  alert: now.state === "overdue" || balance < 0,
                },
              ]}
            />
            {balance < 0 &&
            booking.invoices.some((i) => i.stands && i.invoice_id !== invoice.id) ? (
              <p className="text-muted-foreground px-5 pb-4 text-sm">{t("money.move")}</p>
            ) : null}
          </TintBox>
          <div className="print:hidden">
            <PaymentsBox
              key={`${balance}-${payments.payments.length}`}
              orgSlug={ws.organisation.slug}
              invoiceId={invoice.id}
              payments={payments.payments}
              balance={balance}
              paid={paid}
              people={people}
              today={londonToday()}
            />
          </div>
          {answers.answers ? (
            <div className="print:hidden">
              <KeptBox
                key={JSON.stringify(answers.answers)}
                orgSlug={ws.organisation.slug}
                invoiceId={invoice.id}
                answers={answers.answers}
                people={people}
                today={londonToday()}
              />
            </div>
          ) : null}
          <div className="print:hidden">
            <ListRows
              tone="cream"
              title={t("creditsTitle")}
              count={credits.credits.length || undefined}
              description={t(tookOff ? "creditFinalFirst" : "creditsNone")}
              action={
                credited < invoice.total_pence && !tookOff ? (
                  <Button asChild size="sm" variant="secondary">
                    <Link href={`${events}/${invoice.event_id}/invoices/credit?of=${invoice.id}`}>
                      {t("creditButton")}
                    </Link>
                  </Button>
                ) : undefined
              }
            >
              {credits.credits.map((c) => (
                <ListRow
                  key={c.id}
                  href={`${events}/invoices/${c.id}`}
                  title={c.number}
                  meta={`${formatPence(c.total_pence)} · ${t("issuedOn", { date: formatDate(c.issued_on) })}`}
                />
              ))}
            </ListRows>
          </div>
        </>
      )}
      <div className="border-border bg-surface rounded-(--radius-box) border p-5 print:border-0 print:p-0">
        <InvoiceView content={invoice.content} />
      </div>
    </div>
  );
}
