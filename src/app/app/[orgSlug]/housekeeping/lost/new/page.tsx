import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { EmptyState } from "@/components/ui/feedback";
import { ForbiddenError, type PermissionKey } from "@/core/permissions";
import { getCurrentProperty } from "@/core/properties";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { LostItemForm } from "@/modules/housekeeping/components/lost-forms";
import { loadRoomChoices } from "@/modules/housekeeping/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("housekeeping.lost");
  return { title: t("logItem") };
}

/** Log a found item at the current property (cleaners, inspectors and managers). */
export default async function NewLostItemPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/housekeeping/lost/new">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "housekeeping");
  const loggers: PermissionKey[] = [
    "housekeeping.clean",
    "housekeeping.inspect",
    "housekeeping.manage",
  ];
  if (!loggers.some((k) => can(ws, k))) throw new ForbiddenError(loggers[0]);
  const t = await getTranslations("housekeeping");
  const base = `/app/${ws.organisation.slug}/housekeeping/lost`;
  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader back={{ href: base, label: t("lost.back") }} title={t("lost.logItem")} />
        <EmptyState title={t("noProperty")} />
      </div>
    );
  }
  const rooms = (await loadRoomChoices(ws, await createClient(), current.id)).filter(
    (r) => !r.archived_at,
  );
  const wanted =
    typeof sp.room === "string" && uuidSchema.safeParse(sp.room).success ? sp.room : null;
  const roomId = wanted && rooms.some((r) => r.id === wanted) ? wanted : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("lost.back") }}
        title={t("lost.logItem")}
        description={t("lost.logBody")}
      />
      <TintBox heading="h2" tone="mauve" title={t("lost.detailsTitle")}>
        <BoxBody className="[&>form]:max-w-3xl">
          <LostItemForm
            orgSlug={ws.organisation.slug}
            locationId={current.id}
            rooms={rooms}
            roomId={roomId}
          />
        </BoxBody>
      </TintBox>
    </div>
  );
}
