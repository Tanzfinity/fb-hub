import type { Metadata } from "next";
import { departmentCover } from "@/core/department-kind";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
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
  const { data: type } = await loaded(
    supabase
      .from("hk_room_types")
      .select(
        "id, location_id, name, clean_template_id, inspect_template_id, standard_minutes, archived_at",
      )
      .eq("id", typeId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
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
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/housekeeping/setup?tab=types`, label: t("title") }}
        title={type.name}
        description={archived ? t("archived") : undefined}
      />
      <TintBox heading="h2" tone="peach" title={t("editType")}>
        <BoxBody>
          <RoomTypeForm
            orgSlug={slug}
            locationId={type.location_id}
            templates={templates}
            values={type}
          />
        </BoxBody>
        <OpenRows>
          <OpenRow
            open={archived}
            title={archived ? t("restoreType") : t("archiveType")}
            meta={archived ? t("restoreTypeBody") : t("archiveTypeBody")}
          >
            <ActionForm action={setRoomTypeArchived}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="roomTypeId" value={type.id} />
              <input type="hidden" name="archived" value={archived ? "0" : "1"} />
              <SubmitButton size="md" variant="secondary" className="self-start">
                {archived ? t("restoreType") : t("archiveType")}
              </SubmitButton>
            </ActionForm>
          </OpenRow>
        </OpenRows>
      </TintBox>
    </div>
  );
}
