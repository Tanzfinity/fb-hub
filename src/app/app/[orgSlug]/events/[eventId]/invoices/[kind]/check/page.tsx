import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ActionRow, BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { discardInvoiceDraft, issueInvoice } from "@/modules/events/invoices/actions";
import { InvoiceView } from "@/modules/events/invoices/components/invoice-view";
import { loadInvoiceDrafts } from "@/modules/events/invoices/data";
import { bookingForInvoices } from "@/modules/events/invoices/invoice-page";
import { isInvoiceKind, type InvoicePreview, type Missing } from "@/modules/events/invoices/types";

type Props = PageProps<"/app/[orgSlug]/events/[eventId]/invoices/[kind]/check">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { kind } = await params;
  const t = await getTranslations("events.invoices");
  return { title: isInvoiceKind(kind) ? t(`check.${kind}`) : t("title") };
}

const IN_SETTINGS: Missing[] = ["settings", "vat"];
const IN_BOOKING: Missing[] = ["final_first", "final_stands", "moved", "credits"];

/** The saved draft exactly as the customer will read it, what is still missing, and Issue. */
export default async function CheckInvoicePage({ params }: Props) {
  const { orgSlug, eventId, kind } = await params;
  if (!isInvoiceKind(kind)) notFound();
  const p = await bookingForInvoices(orgSlug, eventId);
  const t = await getTranslations("events.invoices");
  const title = t(`check.${kind}`);
  if (p.limited) return <EventsLimitPage title={title} back={p.tab} failed={p.failed} />;
  const [{ drafts, failed }, preview] = await Promise.all([
    loadInvoiceDrafts(p.supabase, p.org, eventId),
    p.supabase.rpc("ev_preview_invoice", { p_org: p.org, p_event: eventId, p_kind: kind }),
  ]);
  if (!failed && !drafts.some((d) => d.kind === kind)) redirect(p.tab);
  const content = preview.data as unknown as InvoicePreview | null;
  const edit = `${p.base}/${kind}`;
  const fix = (m: Missing) =>
    IN_SETTINGS.includes(m)
      ? { href: `${p.events}/settings/invoices?at=${p.event.location_id}`, label: "settings_link" }
      : IN_BOOKING.includes(m)
        ? { href: p.tab, label: "booking_link" }
        : { href: edit, label: "edit_link" };
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: p.tab, label: p.event.title }}
        keepBack
        title={title}
        actions={
          <Button asChild variant="secondary">
            <Link href={edit}>{t("changeIt")}</Link>
          </Button>
        }
      />
      {!content || preview.error ? (
        <Alert tone="danger">{t("loadError")}</Alert>
      ) : (
        <>
          {content.missing.length ? (
            <Alert tone="warning" title={t("missing.title")} live={false}>
              <ul className="list-disc pl-5">
                {content.missing.map((m) => {
                  const f = fix(m);
                  return (
                    <li key={m}>
                      {t(`missing.${m}`)}{" "}
                      <Link className="font-semibold underline underline-offset-4" href={f.href}>
                        {t(`missing.${f.label as "edit_link"}`)}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Alert>
          ) : null}
          {content.warnings.map((w) => (
            <Alert key={w} tone="warning" live={false}>
              {t(`warnings.${w}`)}
            </Alert>
          ))}
          <div className="border-border bg-surface rounded-(--radius-box) border p-5">
            <InvoiceView content={content} />
          </div>
          {content.missing.length ? null : (
            <TintBox heading="h2" tone="mauve" title={t("issue.title")}>
              <BoxBody>
                <ActionForm action={issueInvoice}>
                  <input type="hidden" name="orgSlug" value={p.ws.organisation.slug} />
                  <input type="hidden" name="eventId" value={eventId} />
                  <input type="hidden" name="kind" value={kind} />
                  <input type="hidden" name="read" value={content.check} />
                  <p>{t("issue.hint")}</p>
                  {content.vat ? <p>{t("issue.vat")}</p> : null}
                  <SubmitButton className="self-start">{t(`issue.button.${kind}`)}</SubmitButton>
                </ActionForm>
              </BoxBody>
            </TintBox>
          )}
          <ActionRow title={t("discard.title")} meta={t("discard.meta")}>
            <ActionForm action={discardInvoiceDraft}>
              <input type="hidden" name="orgSlug" value={p.ws.organisation.slug} />
              <input type="hidden" name="eventId" value={eventId} />
              <input type="hidden" name="kind" value={kind} />
              <SubmitButton size="sm" variant="secondary">
                {t("discard.button")}
              </SubmitButton>
            </ActionForm>
          </ActionRow>
        </>
      )}
    </div>
  );
}
