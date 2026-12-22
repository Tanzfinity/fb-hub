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
import { setRoomArchived } from "@/modules/housekeeping/actions";
import { RoomForm } from "@/modules/housekeeping/components/setup-forms";
import { loadSetupOptions } from "@/modules/housekeeping/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("housekeeping.setup");
  return { title: t("editRoom") };
}

export default async function EditRoomPage({
  params,
}: PageProps<"/app/[orgSlug]/housekeeping/setup/rooms/[roomId]">) {
  const { orgSlug, roomId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "housekeeping");
  requirePermission(ws, "housekeeping.manage");
  if (!uuidSchema.safeParse(roomId).success) notFound();
  const t = await getTranslations("housekeeping.setup");
  const th = await getTranslations("housekeeping");
  const slug = ws.organisation.slug;
  const supabase = await createClient();
  const { data: room } = await supabase
    .from("hk_rooms")
    .select("id, location_id, room_type_id, number, floor, zone, department_id, archived_at")
    .eq("id", roomId)
    .eq("organisation_id", ws.organisation.id)
    .maybeSingle();
  if (!room) notFound();
  const cover = await departmentCover(ws);
  if (housekeepingAccess(ws, cover, room.location_id).limited)
    return (
      <HousekeepingLimitPage
        title={th("roomTitle", { number: room.number })}
        back={`/app/${slug}/housekeeping`}
        failed={cover.failed}
      />
    );
  const { types, departments } = await loadSetupOptions(ws, supabase, room.location_id);
  // Room types in use, plus the room's own type even if it has since been retired.
  const typeChoices = types.filter((ty) => !ty.archived_at || ty.id === room.room_type_id);
  const archived = room.archived_at !== null;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        back={{ href: `/app/${slug}/housekeeping/setup`, label: t("title") }}
        title={th("roomTitle", { number: room.number })}
        description={archived ? t("archived") : t("editRoom")}
      />
      {archived ? null : (
        <Card>
          <CardContent className="pt-6">
            <RoomForm orgSlug={slug} values={room} types={typeChoices} departments={departments} />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>{archived ? t("restoreRoom") : t("archiveRoom")}</CardTitle>
          <CardDescription>
            {archived ? t("restoreRoomBody") : t("archiveRoomBody")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={setRoomArchived}>
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="roomId" value={room.id} />
            <input type="hidden" name="archived" value={archived ? "0" : "1"} />
            <SubmitButton size="md" variant="secondary" className="self-start">
              {archived ? t("restoreRoom") : t("archiveRoom")}
            </SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
