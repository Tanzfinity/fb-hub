import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { SeenField } from "@/components/forms/seen-field";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { saveSopDraft } from "@/modules/sops/actions";
import { SopEditorFields } from "@/modules/sops/components/sop-editor-fields";
import { getSopEditorOptions } from "@/modules/sops/queries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sops");
  return { title: t("editDraft") };
}

export default async function EditSopPage({
  params,
}: PageProps<"/app/[orgSlug]/sops/[docId]/edit">) {
  const { orgSlug, docId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "sop_library");
  if (!can(ws, "sops.edit") || !uuidSchema.safeParse(docId).success) notFound();
  const t = await getTranslations("sops");
  const base = `/app/${ws.organisation.slug}/sops/${docId}`;

  const supabase = await createClient();
  const [{ data: doc }, { data: version }, options] = await Promise.all([
    loaded(
      supabase
        .from("sop_documents")
        .select("id, title, category_id")
        .eq("id", docId)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    ),
    loaded(
      supabase
        .from("sop_versions")
        .select("*")
        .eq("document_id", docId)
        .in("status", ["draft", "rejected"])
        .maybeSingle(),
    ),
    getSopEditorOptions(ws),
  ]);
  if (!doc) notFound();
  if (!version) redirect(base);

  return (
    <div className="flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: base, label: doc.title }}
        eyebrow={t("versionShort", { number: version.version_no })}
        title={t("editDraft")}
      />
      {version.status === "rejected" && version.decision_comment ? (
        <Alert tone="warning" title={t("changesRequested")}>
          {version.decision_comment}
        </Alert>
      ) : null}
      <ActionForm action={saveSopDraft} className="gap-6">
        <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
        <input type="hidden" name="versionId" value={version.id} />
        <SeenField value={version.updated_at} />
        <SopEditorFields
          values={{
            // A draft of a live procedure keeps its proposed title until approval.
            title: version.draft_title ?? doc.title,
            categoryId: version.draft_title ? version.draft_category_id : doc.category_id,
            body: version.body,
            changeSummary: version.change_summary ?? "",
            requiresAcknowledgement: version.requires_acknowledgement,
            targetRoleIds: version.target_role_ids,
            targetLocationIds: version.target_location_ids,
          }}
          {...options}
        />
        <div className="flex flex-wrap gap-2">
          <SubmitButton name="then" value="save" variant="secondary">
            {t("editor.saveDraft")}
          </SubmitButton>
          <SubmitButton name="then" value="submit">
            {t("editor.saveAndSubmit")}
          </SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}
