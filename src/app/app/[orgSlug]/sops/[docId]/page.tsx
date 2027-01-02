import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeopleEver } from "@/core/people";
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
  const { data: doc } = await loaded(
    supabase
      .from("sop_documents")
      .select("*")
      .eq("id", docId)
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .maybeSingle(),
  );
  if (!doc) notFound();

  const [{ data: versions }, people, { data: myAck }] = await Promise.all([
    loaded(
      supabase
        .from("sop_versions")
        .select("*")
        .eq("document_id", doc.id)
        .order("version_no", { ascending: false }),
    ),
    listPeopleEver(ws),
    loaded(
      doc.current_version_id
        ? supabase
            .from("sop_acknowledgements")
            .select("acknowledged_at")
            .eq("version_id", doc.current_version_id)
            .eq("user_id", ws.user.id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ),
  ]);
  const current = (versions ?? []).find((v) => v.id === doc.current_version_id);
  const working = (versions ?? []).find((v) =>
    ["draft", "in_review", "rejected"].includes(v.status),
  );

  // Does the current user need to acknowledge the current version?
  let mustAcknowledge = false;
  if (current?.requires_acknowledgement && !myAck) {
    const { data } = await loaded(
      supabase.rpc("action_items", { p_organisation_id: ws.organisation.id }),
    );
    mustAcknowledge = (data ?? []).some(
      (a) => a.kind === "sop_acknowledgement" && a.ref_id === current.id,
    );
  }
  const { data: ackStatus } =
    current && (canEdit || canApprove)
      ? await loaded(supabase.rpc("sop_acknowledgement_status", { p_version_id: current.id }))
      : { data: null };
  const acked = (ackStatus ?? []).filter((a) => a.acknowledged_at).length;

  const readers = current?.requires_acknowledgement ? ackStatus : null;
  const history = versions && versions.length > 0 && (canEdit || canApprove) ? versions : null;

  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="documentId" value={doc.id} />
    </>
  );

  return (
    <div className="flex flex-col gap-6">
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
        actions={
          canEdit && current && !working ? (
            <ActionForm action={startNewSopVersion} hideSuccess>
              {hidden}
              <SubmitButton variant="secondary">{t("startNewVersion")}</SubmitButton>
            </ActionForm>
          ) : undefined
        }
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
        <TintBox heading="h2" title={t("editor.detailsTitle")} tone="peach">
          <BoxBody>
            <div className="max-w-[70ch]">
              <RichText text={current.body} />
            </div>
          </BoxBody>
          {mustAcknowledge ? (
            <BoxBody>
              <ActionForm action={acknowledgeSop}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="versionId" value={current.id} />
                <p>{t("ackStatement")}</p>
                <SubmitButton className="self-start">{t("acknowledge")}</SubmitButton>
              </ActionForm>
            </BoxBody>
          ) : null}
        </TintBox>
      ) : (
        <Alert tone="info">{t("notPublishedBody")}</Alert>
      )}

      {(canEdit || canApprove) && working ? (
        <TintBox
          heading="h2"
          title={t("workingCopy", { number: working.version_no })}
          count={t(`statuses.${working.status}`)}
          tone="mauve"
          description={
            working.status === "in_review"
              ? t("submittedBy", {
                  name: displayName(people, working.submitted_by),
                  time: formatDateTime(working.submitted_at),
                })
              : working.change_summary || t("noSummary")
          }
        >
          <BoxBody>
            {working.status === "rejected" && working.decision_comment ? (
              <Alert tone="warning" title={t("changesRequested")}>
                {working.decision_comment}
              </Alert>
            ) : null}
            {working.status === "in_review" ? (
              <div className="max-w-[70ch]">
                <RichText text={working.body} />
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {canEdit && working.status !== "in_review" ? (
                <Button asChild variant="secondary">
                  <Link href={`/app/${slug}/sops/${doc.id}/edit`}>{t("editDraft")}</Link>
                </Button>
              ) : null}
              {canEdit && working.status !== "in_review" ? (
                <ActionForm action={transitionSop}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="versionId" value={working.id} />
                  <input type="hidden" name="action" value="submit" />
                  <SubmitButton variant={mustAcknowledge ? "secondary" : "primary"}>
                    {t("submit")}
                  </SubmitButton>
                </ActionForm>
              ) : null}
            </div>
            {canApprove && working.status === "in_review" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <ActionForm action={transitionSop}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="versionId" value={working.id} />
                  <input type="hidden" name="action" value="approve" />
                  <p className="text-muted-foreground">{t("approveHint")}</p>
                  <SubmitButton
                    variant={mustAcknowledge ? "secondary" : "primary"}
                    className="self-start"
                  >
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
                  <SubmitButton variant="secondary" className="self-start">
                    {t("reject")}
                  </SubmitButton>
                </ActionForm>
              </div>
            ) : null}
          </BoxBody>
        </TintBox>
      ) : null}

      {readers || history ? (
        <TintBox heading="h2" title={t("records")} tone="cream">
          <OpenRows>
            {readers ? (
              <OpenRow title={t("ackProgress", { done: acked, total: readers.length })}>
                {readers.length === 0 ? (
                  <p className="text-muted-foreground">{t("noAudience")}</p>
                ) : (
                  <ul className="divide-border flex flex-col divide-y">
                    {readers.map((a) => (
                      <li
                        key={a.user_id}
                        className="flex min-h-11 items-center justify-between gap-3 py-2"
                      >
                        <span>{a.full_name || tc("unnamedColleague")}</span>
                        <span className="text-right font-bold">
                          {a.acknowledged_at ? formatDateTime(a.acknowledged_at) : t("outstanding")}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </OpenRow>
            ) : null}
            {history ? (
              <OpenRow title={t("history")} word={history.length}>
                <ul className="divide-border flex flex-col divide-y">
                  {history.map((v) => (
                    <li key={v.id} className="flex flex-col py-2">
                      <span className="flex justify-between gap-3">
                        <span className="font-semibold">
                          {t("versionShort", { number: v.version_no })}
                        </span>
                        <span className="font-bold">{t(`statuses.${v.status}`)}</span>
                      </span>
                      <span className="text-muted-foreground text-sm">
                        {v.published_at
                          ? t("approvedBy", {
                              name: displayName(people, v.decided_by),
                              time: formatDateTime(v.published_at),
                            })
                          : formatDateTime(v.created_at)}
                      </span>
                      {v.change_summary ? (
                        <span className="text-muted-foreground text-sm">{v.change_summary}</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </OpenRow>
            ) : null}
          </OpenRows>
        </TintBox>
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
