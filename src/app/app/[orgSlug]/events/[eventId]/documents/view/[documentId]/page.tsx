import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert, Badge } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { uuidSchema } from "@/core/schemas";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { PrintButton } from "@/modules/events/components/print-button";
import {
  copyToSheet,
  newDocumentLink,
  recordSignature,
  withdrawDocument,
} from "@/modules/events/documents/actions";
import { DocumentView } from "@/modules/events/documents/components/document-view";
import { LinkCard } from "@/modules/events/documents/components/link-card";
import { loadDocument, loadDocuments } from "@/modules/events/documents/data";
import { documentPage } from "@/modules/events/documents/document-page";
import { daysText } from "@/modules/events/documents/link";
import { isClosed, type EventStatus } from "@/modules/events/constants";
import { STATE_TONE } from "@/modules/events/documents/types";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events.documents");
  return { title: t("title") };
}

/** One version as it was sent, where it stands, and what can be done with it. */
export default async function DocumentPage({
  params,
}: PageProps<"/app/[orgSlug]/events/[eventId]/documents/view/[documentId]">) {
  const { orgSlug, eventId, documentId } = await params;
  if (!uuidSchema.safeParse(documentId).success) notFound();
  const p = await documentPage(orgSlug, eventId, { reading: true });
  const t = await getTranslations("events.documents");
  if (p.limited) return <EventsLimitPage title={t("title")} back={p.tab} failed={p.failed} />;
  const [doc, all] = await Promise.all([
    loadDocument(p.supabase, p.org, eventId, documentId),
    loadDocuments(p.supabase, p.org, eventId),
  ]);
  if (!doc) notFound();
  const c = doc.content;
  const state = all.documents.find((d) => d.id === documentId)?.state;
  // Copying is once per booking: only the lines that stand are offered (as ev_document_to_sheet checks).
  const superseded = all.documents.some(
    (d) =>
      d.accepted_on &&
      ((d.kind === doc.kind && d.version > doc.version) ||
        (d.kind === "contract" && doc.kind === "proposal")),
  );
  const copied = all.documents.find((d) => d.sheet_copied_at)?.sheet_copied_at;
  const today = londonToday();
  const open = !isClosed(p.event.status as EventStatus);
  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={p.ws.organisation.slug} />
      <input type="hidden" name="documentId" value={doc.id} />
    </>
  );
  const seller = c.seller?.name ?? "";
  return (
    <div className="flex flex-col gap-6">
      <div className="print:hidden">
        <PageHeader
          back={{ href: p.tab, label: p.event.title }}
          keepBack
          title={t("versionOf", { kind: t(`kinds.${doc.kind}`), version: doc.version })}
          actions={<PrintButton label={t("print")} />}
        />
      </div>
      {all.failed || !state ? (
        <Alert tone="danger">{t("loadError")}</Alert>
      ) : (
        <div className="flex flex-wrap items-center gap-3 print:hidden">
          <Badge tone={STATE_TONE[state]}>{t(`states.${state}`)}</Badge>
          <p>
            {doc.accepted_on
              ? t(doc.accepted_how === "paper" ? "acceptedPaper" : "acceptedOnline", {
                  name: doc.accepted_name ?? "",
                  date: formatDate(doc.accepted_on),
                  when: formatDateTime(doc.accepted_at),
                })
              : t(`stateHint.${state}`, { date: formatDate(doc.valid_until) })}
          </p>
        </div>
      )}

      {p.manages &&
      (state === "accepted" ||
        state === "open" ||
        state === "changed" ||
        state === "past" ||
        state === "expired") ? (
        <TintBox heading="h2" tone="mauve" title={t("actions")} className="print:hidden">
          <OpenRows>
            {state === "accepted" ? (
              <OpenRow
                title={t("sheet.title")}
                meta={
                  copied
                    ? t("sheet.done", { date: formatDate(copied) })
                    : t(superseded ? "sheet.later" : "sheet.meta")
                }
              >
                {copied || superseded || !open ? (
                  <p>{t(copied ? "sheet.byHand" : superseded ? "sheet.later" : "closed")}</p>
                ) : (
                  <ActionForm action={copyToSheet}>
                    {hidden}
                    <p className="text-muted-foreground text-sm">{t("sheet.hint")}</p>
                    <SubmitButton size="sm" className="self-start">
                      {t("sheet.button")}
                    </SubmitButton>
                  </ActionForm>
                )}
              </OpenRow>
            ) : null}
            {state === "accepted" || state === "open" ? (
              <OpenRow title={t("newLink.title")} meta={t("newLink.meta")}>
                <LinkCard
                  action={newDocumentLink}
                  button={t("newLink.button")}
                  hint={t("newLink.hint")}
                  fields={{ orgSlug: p.ws.organisation.slug, documentId: doc.id }}
                  mail={{
                    to: p.details?.email ?? null,
                    subject: t(`mail.subject.${doc.kind}`, {
                      venue: seller,
                      date: daysText(c.event.starts_at, c.event.ends_at, t("mail.to")),
                    }),
                    before: t(`mail.before.${doc.kind}`, { name: c.client.name ?? "" }),
                    after: t("mail.after", { venue: seller }),
                  }}
                />
              </OpenRow>
            ) : null}
            {state === "open" || ((state === "expired" || state === "past") && open) ? (
              <OpenRow title={t("paper.title")} meta={t("paper.meta")}>
                <ActionForm action={recordSignature}>
                  {hidden}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field id="doc-sign-name" label={t("paper.name")}>
                      <Input
                        name="name"
                        required
                        minLength={2}
                        maxLength={120}
                        defaultValue={c.client.name ?? ""}
                      />
                    </Field>
                    <Field id="doc-sign-on" label={t("paper.on")}>
                      <Input name="signedOn" type="date" required max={today} />
                    </Field>
                  </div>
                  <p className="text-muted-foreground text-sm">{t("paper.hint")}</p>
                  <SubmitButton size="sm" className="self-start">
                    {t("paper.button")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
            ) : null}
            {state !== "accepted" ? (
              <OpenRow title={t("withdraw.title")} meta={t("withdraw.meta")}>
                <ActionForm action={withdrawDocument}>
                  {hidden}
                  <p>{t("withdraw.hint")}</p>
                  <SubmitButton size="sm" variant="destructive" className="self-start">
                    {t("withdraw.button")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
            ) : null}
          </OpenRows>
        </TintBox>
      ) : null}

      <div className="border-border bg-surface rounded-(--radius-box) border p-5 print:border-0 print:p-0">
        {doc.accepted_on ? (
          <p className="mb-4 hidden font-semibold print:block">
            {t(doc.accepted_how === "paper" ? "acceptedPaper" : "acceptedOnline", {
              name: doc.accepted_name ?? "",
              date: formatDate(doc.accepted_on),
              when: formatDateTime(doc.accepted_at),
            })}
          </p>
        ) : null}
        {state && state !== "open" && state !== "accepted" ? (
          <p className="mb-4 hidden font-semibold print:block">
            {t(`states.${state}`)}. {t(`stateHint.${state}`, { date: formatDate(doc.valid_until) })}
          </p>
        ) : null}
        <DocumentView
          content={c}
          version={doc.version}
          issuedAt={doc.issued_at}
          fingerprint={doc.fingerprint}
          toSign={state === "open"}
        />
      </div>
    </div>
  );
}
