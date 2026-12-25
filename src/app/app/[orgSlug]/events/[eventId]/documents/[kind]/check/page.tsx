import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { issueDocument } from "@/modules/events/documents/actions";
import { DocumentView } from "@/modules/events/documents/components/document-view";
import { LinkCard } from "@/modules/events/documents/components/link-card";
import { loadDocuments, loadDrafts } from "@/modules/events/documents/data";
import { documentPage } from "@/modules/events/documents/document-page";
import { daysText } from "@/modules/events/documents/link";
import { isKind, type Preview } from "@/modules/events/documents/types";

type Props = PageProps<"/app/[orgSlug]/events/[eventId]/documents/[kind]/check">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { kind } = await params;
  const t = await getTranslations("events.documents");
  return { title: t(isKind(kind) ? `check.${kind}` : "title") };
}

/** The saved draft exactly as the organiser will read it, what is still missing, and the link. */
export default async function CheckDocumentPage({ params }: Props) {
  const { orgSlug, eventId, kind } = await params;
  if (!isKind(kind)) notFound();
  const p = await documentPage(orgSlug, eventId);
  const t = await getTranslations("events.documents");
  const title = t(`check.${kind}`);
  if (p.limited) return <EventsLimitPage title={title} back={p.tab} failed={p.failed} />;
  // The draft first: if it changes while the preview is read, sending is refused, never the reverse.
  const drafts = await loadDrafts(p.supabase, p.org, eventId);
  const draft = drafts[kind];
  if (!draft && !drafts.failed) redirect(`${p.base}/${kind}`);
  const [preview, sent] = await Promise.all([
    p.supabase.rpc("ev_preview_document", { p_org: p.org, p_event: eventId, p_kind: kind }),
    loadDocuments(p.supabase, p.org, eventId),
  ]);
  const content = preview.data as unknown as Preview | null;
  const settings = `/app/${p.ws.organisation.slug}/events/settings/contracts`;
  const own = sent.documents.filter((d) => d.kind === kind);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: p.tab, label: p.event.title }}
        keepBack
        title={title}
        actions={
          p.open ? (
            <Button asChild variant="secondary">
              <Link href={`${p.base}/${kind}`}>{t("changeIt")}</Link>
            </Button>
          ) : null
        }
      />
      {!content || !draft ? (
        <Alert tone="danger">{t("loadError")}</Alert>
      ) : (
        <>
          {!p.open ? <Alert live={false}>{t("closed")}</Alert> : null}
          {content.missing.length ? (
            <Alert tone="warning" title={t("missing.title")} live={false}>
              <ul className="list-disc pl-5">
                {content.missing.map((m) => (
                  <li key={m}>
                    {t(`missing.${m}`)}{" "}
                    <Link
                      className="font-semibold underline underline-offset-4"
                      href={m === "seller" || m === "terms" ? settings : `${p.base}/${kind}`}
                    >
                      {t(m === "seller" || m === "terms" ? "missing.settings" : "missing.edit")}
                    </Link>
                  </li>
                ))}
              </ul>
            </Alert>
          ) : null}
          <div className="border-border bg-surface rounded-(--radius-box) border p-5">
            <DocumentView content={content} />
          </div>
          {p.open && !content.missing.length ? (
            <TintBox heading="h2" tone="mauve" title={t(`make.${kind}`)}>
              <BoxBody>
                <LinkCard
                  action={issueDocument}
                  button={t("makeLink")}
                  hint={t("makeHint")}
                  notice={
                    own.some((d) => d.state === "accepted")
                      ? t("replacesAccepted")
                      : own.some((d) => d.state === "open")
                        ? t("replacesOpen")
                        : undefined
                  }
                  fields={{
                    orgSlug: p.ws.organisation.slug,
                    eventId,
                    kind,
                    read: draft.updatedAt,
                  }}
                  mail={{
                    to: p.details?.email ?? null,
                    subject: t(`mail.subject.${kind}`, {
                      venue: content.seller?.name ?? "",
                      date: daysText(p.event.starts_at, p.event.ends_at, t("mail.to")),
                    }),
                    before: t(`mail.before.${kind}`, { name: content.client.name ?? "" }),
                    after: t("mail.after", { venue: content.seller?.name ?? "" }),
                  }}
                  openBase={`${p.base}/view`}
                />
              </BoxBody>
            </TintBox>
          ) : null}
        </>
      )}
    </div>
  );
}
