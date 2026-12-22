import type { Metadata } from "next";
import { departmentCover } from "@/core/department-kind";
import { formatLongDate } from "@/core/time";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { housekeepingAccess } from "@/modules/housekeeping/access";
import { HousekeepingLimitPage } from "@/modules/housekeeping/components/housekeeping-limit";
import { setRoomTypeArchived } from "@/modules/housekeeping/actions";
import { RoomTypeForm } from "@/modules/housekeeping/components/setup-forms";
import { loadSetupOptions } from "@/modules/housekeeping/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("housekeeping.setup");
  return { title: t("editType") };
}

export default async function EditRoomTypePage({
  params,
}: PageProps<"/app/[orgSlug]/housekeeping/setup/types/[typeId]">) {
  const { orgSlug, typeId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "housekeeping");
  requirePermission(ws, "housekeeping.manage");
  if (!uuidSchema.safeParse(typeId).success) notFound();
  const t = await getTranslations("housekeeping.setup");
  const slug = ws.organisation.slug;
  const supabase = await createClient();
  const { data: type } = await supabase
    .from("hk_room_types")
    .select(
      "id, location_id, name, clean_template_id, inspect_template_id, standard_minutes, archived_at",
    )
    .eq("id", typeId)
    .eq("organisation_id", ws.organisation.id)
    .maybeSingle();
  if (!type) notFound();
  const cover = await departmentCover(ws);
  if (housekeepingAccess(ws, cover, type.location_id).limited)
    return (
      <HousekeepingLimitPage
        title={type.name}
        back={`/app/${slug}/housekeeping`}
        failed={cover.failed}
      />
    );
  const { templates } = await loadSetupOptions(ws, supabase, type.location_id);
  const archived = type.archived_at !== null;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        back={{ href: `/app/${slug}/housekeeping/setup`, label: t("title") }}
        title={type.name}
        description={archived ? t("archived") : t("editType")}
      />
      <Card>
        <CardContent className="pt-6">
          <RoomTypeForm
            orgSlug={slug}
            locationId={type.location_id}
            templates={templates}
            values={type}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{archived ? t("restoreType") : t("archiveType")}</CardTitle>
          <CardDescription>
            {archived ? t("restoreTypeBody") : t("archiveTypeBody")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={setRoomTypeArchived}>
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="roomTypeId" value={type.id} />
            <input type="hidden" name="archived" value={archived ? "0" : "1"} />
            <SubmitButton size="md" variant="secondary" className="self-start">
              {archived ? t("restoreType") : t("archiveType")}
            </SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
