import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { createSop } from "@/modules/sops/actions";
import { SopEditorFields } from "@/modules/sops/components/sop-editor-fields";
import { getSopEditorOptions } from "@/modules/sops/queries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sops");
  return { title: t("new") };
}

export default async function NewSopPage({ params }: PageProps<"/app/[orgSlug]/sops/new">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "sop_library");
  if (!can(ws, "sops.edit")) notFound();
  const t = await getTranslations("sops");
  const options = await getSopEditorOptions(ws);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/sops`, label: t("title") }}
        title={t("new")}
        description={t("newDescription")}
      />
      <ActionForm action={createSop} className="gap-6">
        <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
        <SopEditorFields
          values={{
            title: "",
            categoryId: null,
            body: "",
            changeSummary: "",
            requiresAcknowledgement: true,
            targetRoleIds: [],
            targetLocationIds: [],
          }}
          {...options}
        />
        <SubmitButton className="self-start">{t("editor.createDraft")}</SubmitButton>
      </ActionForm>
    </div>
  );
}
