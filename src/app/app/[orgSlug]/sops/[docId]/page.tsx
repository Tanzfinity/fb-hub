import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, FilePen, FileCheck2, Users } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime } from "@/core/time";
import {
  acknowledgeSop,
  archiveSop,
  startNewSopVersion,
  transitionSop,
} from "@/modules/sops/actions";
import { RichText } from "@/components/ui/rich-text";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sops");
  return { title: t("title") };
}

const STATUS_TONE = {
  draft: "neutral",
  in_review: "warning",
  rejected: "danger",
  published: "success",
  superseded: "neutral",
} as const;

export default async function SopPage({ params }: PageProps<"/app/[orgSlug]/sops/[docId]">) {
  const { orgSlug, docId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "sop_library");
  if (!uuidSchema.safeParse(docId).success) notFound();
  const t = await getTranslations("sops");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const canEdit = can(ws, "sops.edit");
  const canApprove = can(ws, "sops.approve");

  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("sop_documents")
    .select("*")
    .eq("id", docId)
    .eq("organisation_id", ws.organisation.id)
    .is("archived_at", null)
    .maybeSingle();
  if (!doc) notFound();

  const [{ data: versions }, people, { data: myAck }] = await Promise.all([
    supabase
      .from("sop_versions")
      .select("*")
      .eq("document_id", doc.id)
      .order("version_no", { ascending: false }),
    listPeople(ws),
    doc.current_version_id
      ? supabase
          .from("sop_acknowledgements")
          .select("acknowledged_at")
          .eq("version_id", doc.current_version_id)
          .eq("user_id", ws.user.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const current = (versions ?? []).find((v) => v.id === doc.current_version_id);
  const working = (versions ?? []).find((v) =>
    ["draft", "in_review", "rejected"].includes(v.status),
  );

  // Does the current user need to acknowledge the current version?
  let mustAcknowledge = false;
  if (current?.requires_acknowledgement && !myAck) {
    const { data } = await supabase.rpc("action_items", { p_organisation_id: ws.organisation.id });
    mustAcknowledge = (data ?? []).some(
      (a) => a.kind === "sop_acknowledgement" && a.ref_id === current.id,
    );
  }
  const { data: ackStatus } =
    current && (canEdit || canApprove)
      ? await supabase.rpc("sop_acknowledgement_status", { p_version_id: current.id })
      : { data: null };
  const acked = (ackStatus ?? []).filter((a) => a.acknowledged_at).length;

  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="documentId" value={doc.id} />
    </>
  );

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/sops`, label: t("title") }}
        eyebrow={
          current
            ? t("versionPublished", {
                number: current.version_no,
                date: formatDate(current.published_at),
              })
            : t("notPublished")
        }
        title={doc.title}
      />

      {current && myAck ? (
        <Alert tone="success">
          {t("youAcknowledged", { time: formatDateTime(myAck.acknowledged_at) })}
        </Alert>
      ) : null}
      {mustAcknowledge && current ? (
        <Alert tone="warning" title={t("pleaseRead")}>
          {current.change_summary || t("pleaseReadBody")}
        </Alert>
      ) : null}

      {current ? (
        <Card>
          <CardContent className="pt-5 sm:pt-6">
            <RichText text={current.body} />
          </CardContent>
        </Card>
      ) : (
        <Alert tone="info">{t("notPublishedBody")}</Alert>
      )}

      {mustAcknowledge && current ? (
        <ActionForm action={acknowledgeSop}>
          <input type="hidden" name="orgSlug" value={slug} />
          <input type="hidden" name="versionId" value={current.id} />
          <p className="text-muted-foreground text-sm">{t("ackStatement")}</p>
          <SubmitButton className="self-start">
            <CheckCircle2 aria-hidden />
            {t("acknowledge")}
          </SubmitButton>
        </ActionForm>
      ) : null}

      {(canEdit || canApprove) && working ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>{t("workingCopy", { number: working.version_no })}</CardTitle>
              <Badge tone={STATUS_TONE[working.status as keyof typeof STATUS_TONE]}>
                {t(`statuses.${working.status}`)}
              </Badge>
            </div>
            <CardDescription>
              {working.status === "in_review"
                ? t("submittedBy", {
                    name: displayName(people, working.submitted_by),
                    time: formatDateTime(working.submitted_at),
                  })
                : working.change_summary || t("noSummary")}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {working.status === "rejected" && working.decision_comment ? (
              <Alert tone="warning" title={t("changesRequested")}>
                {working.decision_comment}
              </Alert>
            ) : null}
            {working.status === "in_review" ? (
              <div className="border-border rounded-md border p-4">
                <RichText text={working.body} />
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {canEdit && working.status !== "in_review" ? (
                <Button asChild variant="secondary" size="md">
                  <Link href={`/app/${slug}/sops/${doc.id}/edit`}>
                    <FilePen aria-hidden />
                    {t("editDraft")}
                  </Link>
                </Button>
              ) : null}
              {canEdit && working.status !== "in_review" ? (
                <ActionForm action={transitionSop}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="versionId" value={working.id} />
                  <input type="hidden" name="action" value="submit" />
                  <SubmitButton size="md">{t("submit")}</SubmitButton>
                </ActionForm>
              ) : null}
            </div>
            {canApprove && working.status === "in_review" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <ActionForm action={transitionSop}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="versionId" value={working.id} />
                  <input type="hidden" name="action" value="approve" />
                  <p className="text-muted-foreground text-sm">{t("approveHint")}</p>
                  <SubmitButton size="md" className="self-start">
                    <FileCheck2 aria-hidden />
                    {t("approve")}
                  </SubmitButton>
                </ActionForm>
                <ActionForm action={transitionSop}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="versionId" value={working.id} />
                  <input type="hidden" name="action" value="reject" />
                  <Field id="reject-comment" label={t("rejectComment")}>
                    <Textarea name="comment" required maxLength={1000} className="min-h-20" />
                  </Field>
                  <SubmitButton size="md" variant="secondary" className="self-start">
                    {t("reject")}
                  </SubmitButton>
                </ActionForm>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {canEdit && current && !working ? (
        <ActionForm action={startNewSopVersion} hideSuccess>
          {hidden}
          <SubmitButton variant="secondary" size="md" className="self-start">
            <FilePen aria-hidden />
            {t("startNewVersion")}
          </SubmitButton>
        </ActionForm>
      ) : null}

      {ackStatus && current?.requires_acknowledgement ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="size-5" aria-hidden />
              {t("ackProgress", { done: acked, total: ackStatus.length })}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {ackStatus.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("noAudience")}</p>
            ) : (
              <ul className="divide-border flex flex-col divide-y">
                {ackStatus.map((a) => (
                  <li key={a.user_id} className="flex items-center justify-between py-2 text-sm">
                    <span>{a.full_name || tc("unnamedColleague")}</span>
                    {a.acknowledged_at ? (
                      <Badge tone="success">{formatDateTime(a.acknowledged_at)}</Badge>
                    ) : (
                      <Badge tone="warning">{t("outstanding")}</Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}

      {versions && versions.length > 0 && (canEdit || canApprove) ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("history")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                  <span className="font-semibold">
                    {t("versionShort", { number: v.version_no })}
                  </span>
                  <Badge tone={STATUS_TONE[v.status as keyof typeof STATUS_TONE]}>
                    {t(`statuses.${v.status}`)}
                  </Badge>
                  <span className="text-muted-foreground">
                    {v.published_at
                      ? t("approvedBy", {
                          name: displayName(people, v.decided_by),
                          time: formatDateTime(v.published_at),
                        })
                      : formatDateTime(v.created_at)}
                  </span>
                  {v.change_summary ? (
                    <span className="text-muted-foreground w-full">{v.change_summary}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {canEdit ? (
        <ActionForm action={archiveSop} hideSuccess>
          {hidden}
          <SubmitButton variant="ghost" size="sm" className="self-start">
            {t("archive")}
          </SubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );
}
