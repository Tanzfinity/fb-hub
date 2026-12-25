import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { addDays, londonToday } from "@/core/time";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { DocumentEditor } from "@/modules/events/documents/components/document-editor";
import { loadDrafts, loadPrices, loadSeller } from "@/modules/events/documents/data";
import { documentPage } from "@/modules/events/documents/document-page";
import { fromContent, startingDraft } from "@/modules/events/documents/draft";
import { isKind } from "@/modules/events/documents/types";

type Props = PageProps<"/app/[orgSlug]/events/[eventId]/documents/[kind]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { kind } = await params;
  const t = await getTranslations("events.documents");
  return { title: t(isKind(kind) ? `write.${kind}` : "title") };
}

/** Writing a proposal or a contract. A first contract starts from the proposal, if there is one. */
export default async function EditDocumentPage({ params }: Props) {
  const { orgSlug, eventId, kind } = await params;
  if (!isKind(kind)) notFound();
  const p = await documentPage(orgSlug, eventId);
  const t = await getTranslations("events.documents");
  const title = t(`write.${kind}`);
  if (p.limited) return <EventsLimitPage title={title} back={p.tab} failed={p.failed} />;
  const [drafts, prices, seller] = await Promise.all([
    loadDrafts(p.supabase, p.org, eventId),
    loadPrices(p.supabase, p.org, p.event.location_id),
    loadSeller(p.supabase, p.org, p.event.location_id),
  ]);
  const today = londonToday();
  const own = drafts[kind];
  const from = own ?? (kind === "contract" ? drafts.proposal : null);
  const start = from
    ? {
        ...fromContent(from.content),
        ...(own ? {} : { validUntil: addDays(today, 14) }),
      }
    : startingDraft({ guests: p.event.guests, details: p.details, today });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader back={{ href: p.tab, label: p.event.title }} keepBack title={title} />
      {drafts.failed || prices.failed || seller.failed ? (
        <Alert tone="danger">{t("loadError")}</Alert>
      ) : !p.open ? (
        <Alert live={false}>{t("closed")}</Alert>
      ) : (
        <>
          {!own && from ? <Alert live={false}>{t("fromProposal")}</Alert> : null}
          <DocumentEditor
            key={own?.updatedAt ?? "new"}
            orgSlug={p.ws.organisation.slug}
            eventId={eventId}
            kind={kind}
            start={start}
            seen={own?.updatedAt ?? null}
            prices={prices.items.filter((i) => !i.archived_at)}
            vatRegistered={seller.seller?.vat_registered ?? false}
          />
        </>
      )}
    </div>
  );
}
