import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert } from "@/components/ui/feedback";
import { displayName, listPeopleEver } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { departmentCover } from "@/core/department-kind";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { housekeepingAccess } from "@/modules/housekeeping/access";
import { HousekeepingLimit } from "@/modules/housekeeping/components/housekeeping-limit";
import {
  LostDisposeForm,
  LostOutcomeForms,
  LostOwnerForm,
} from "@/modules/housekeeping/components/lost-forms";
import { CLOSED_LOST_STATUSES, isPastKeeping, type LostStatus } from "@/modules/housekeeping/lost";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("housekeeping.lost");
  return { title: t("title") };
}

/** One lost item: where it was found and kept, its outcome, and (managers) the owner's details. */
export default async function LostItemPage({
  params,
}: PageProps<"/app/[orgSlug]/housekeeping/lost/[itemId]">) {
  const { orgSlug, itemId } = await params;
  const signedIn = await getWorkspace(orgSlug);
  requireModule(signedIn, "housekeeping");
  if (!uuidSchema.safeParse(itemId).success) notFound();
  const t = await getTranslations("housekeeping");
  const slug = signedIn.organisation.slug;
  const base = `/app/${slug}/housekeeping/lost`;
  const org = signedIn.organisation.id;

  const supabase = await createClient();
  const [{ data: item }, people, cover] = await Promise.all([
    loaded(
      supabase
        .from("hk_lost_items")
        .select("*")
        .eq("id", itemId)
        .eq("organisation_id", org)
        .maybeSingle(),
    ),
    listPeopleEver(signedIn),
    departmentCover(signedIn),
  ]);
  if (!item) notFound();
  const { ws, limited, ownerDetails } = housekeepingAccess(signedIn, cover, item.location_id);
  const manager = can(ws, "housekeeping.manage");
  const canDispose = can(ws, "housekeeping.lost_dispose");
  const [{ data: room }, owner] = await Promise.all([
    loaded(
      item.room_id
        ? supabase.from("hk_rooms").select("number").eq("id", item.room_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ),
    // Owner details are private: housekeeping and whole-property managers only (the function
    // checks again).
    ownerDetails
      ? supabase.rpc("hk_lost_owner", { p_org: org, p_item_id: itemId })
      : Promise.resolve({ data: null, error: null }),
  ]);

  const status = item.status as LostStatus;
  const open = !CLOSED_LOST_STATUSES.includes(status);
  const past = status === "held" && isPastKeeping(item.dispose_after, londonToday());
  const place = item.room_id
    ? room
      ? t("roomTitle", { number: room.number })
      : t("lost.aRoom")
    : t("lost.publicArea");
  const ownerRow = owner.data?.[0];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("lost.back") }}
        eyebrow={t(`lost.categories.${item.category}` as "lost.categories.other")}
        title={item.description}
      />

      <TintBox heading="h2" tone="peach" title={t("lost.detailsTitle")}>
        <FactRows
          facts={[
            { label: t("lost.status"), value: t(`lost.statuses.${status}`) },
            {
              label: t("lost.foundWhen"),
              value: [formatDateTime(item.found_at), displayName(people, item.found_by)]
                .filter(Boolean)
                .join(" · "),
            },
            { label: t("lost.where"), value: place },
            { label: t("lost.keptIn"), value: item.storage_location ?? t("lost.notRecorded") },
            {
              label: t("lost.keepUntilLabel"),
              value: [formatDate(item.dispose_after), past ? t("lost.pastDate") : null]
                .filter(Boolean)
                .join(" · "),
              alert: past,
            },
            item.closed_at
              ? {
                  label: t("lost.closed"),
                  value: [formatDateTime(item.closed_at), displayName(people, item.closed_by)]
                    .filter(Boolean)
                    .join(" · "),
                }
              : null,
            item.close_note ? { label: t("lost.outcomeNote"), value: item.close_note } : null,
          ]}
        />
      </TintBox>

      {limited ? (
        <HousekeepingLimit failed={cover.failed} />
      ) : manager && !ownerDetails ? (
        <Alert tone="info">{t("departmentLimits.ownerDetails")}</Alert>
      ) : null}

      {(open && (manager || canDispose)) || ownerDetails ? (
        <TintBox heading="h2" tone="mauve" title={t("lost.changeTitle")}>
          <OpenRows>
            {open && manager ? (
              <OpenRow title={t("lost.outcomeTitle")} meta={t("lost.outcomeBody")}>
                <LostOutcomeForms
                  orgSlug={slug}
                  itemId={item.id}
                  statuses={
                    status === "claimed"
                      ? ["returned", "handed_to_police"]
                      : ["claimed", "returned", "handed_to_police"]
                  }
                />
              </OpenRow>
            ) : null}
            {open && canDispose ? (
              <OpenRow title={t("lost.disposeTitle")}>
                <LostDisposeForm orgSlug={slug} itemId={item.id} />
              </OpenRow>
            ) : null}
            {ownerDetails ? (
              <OpenRow
                title={t("lost.ownerTitle")}
                meta={t("lost.ownerBody")}
                open={Boolean(owner.error)}
              >
                {owner.error ? (
                  <Alert tone="danger">{t("lost.ownerFailed")}</Alert>
                ) : (
                  <LostOwnerForm
                    orgSlug={slug}
                    itemId={item.id}
                    values={{
                      name: ownerRow?.owner_name ?? "",
                      contact: ownerRow?.owner_contact ?? "",
                    }}
                  />
                )}
              </OpenRow>
            ) : null}
          </OpenRows>
        </TintBox>
      ) : null}
    </div>
  );
}
