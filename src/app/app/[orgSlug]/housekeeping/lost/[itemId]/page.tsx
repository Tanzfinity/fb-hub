import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { displayName, listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { departmentCover } from "@/core/department-kind";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, formatLongDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { housekeepingAccess } from "@/modules/housekeeping/access";
import { HousekeepingLimit } from "@/modules/housekeeping/components/housekeeping-limit";
import {
  LostDisposeForm,
  LostOutcomeForms,
  LostOwnerForm,
} from "@/modules/housekeeping/components/lost-forms";
import {
  CLOSED_LOST_STATUSES,
  isPastKeeping,
  lostStatusTone,
  type LostStatus,
} from "@/modules/housekeeping/lost";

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
    supabase
      .from("hk_lost_items")
      .select("*")
      .eq("id", itemId)
      .eq("organisation_id", org)
      .maybeSingle(),
    listPeople(signedIn),
    departmentCover(signedIn),
  ]);
  if (!item) notFound();
  const { ws, limited, ownerDetails } = housekeepingAccess(signedIn, cover, item.location_id);
  const manager = can(ws, "housekeeping.manage");
  const canDispose = can(ws, "housekeeping.lost_dispose");
  const [{ data: room }, { data: location }, owner] = await Promise.all([
    item.room_id
      ? supabase.from("hk_rooms").select("number").eq("id", item.room_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("locations").select("name").eq("id", item.location_id).maybeSingle(),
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
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <PageHeader
        kicker={[formatLongDate(new Date()), location?.name].filter(Boolean).join(" · ")}
        back={{ href: base, label: t("lost.back") }}
        eyebrow={t(`lost.categories.${item.category}` as "lost.categories.other")}
        title={item.description}
      />

      <Card>
        <CardContent className="flex flex-col gap-3 pt-5 sm:pt-6">
          <div className="flex flex-wrap gap-2">
            <Badge tone={lostStatusTone(status)}>{t(`lost.statuses.${status}`)}</Badge>
            {past ? <Badge tone="danger">{t("lost.pastDate")}</Badge> : null}
          </div>
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-muted-foreground">{t("lost.foundWhen")}</dt>
            <dd>
              {[formatDateTime(item.found_at), displayName(people, item.found_by)]
                .filter(Boolean)
                .join(" · ")}
            </dd>
            <dt className="text-muted-foreground">{t("lost.where")}</dt>
            <dd>{place}</dd>
            <dt className="text-muted-foreground">{t("lost.keptIn")}</dt>
            <dd>{item.storage_location ?? t("lost.notRecorded")}</dd>
            <dt className="text-muted-foreground">{t("lost.keepUntilLabel")}</dt>
            <dd>{formatDate(item.dispose_after)}</dd>
            {item.closed_at ? (
              <>
                <dt className="text-muted-foreground">{t("lost.closed")}</dt>
                <dd>
                  {[formatDateTime(item.closed_at), displayName(people, item.closed_by)]
                    .filter(Boolean)
                    .join(" · ")}
                </dd>
              </>
            ) : null}
          </dl>
          {item.close_note ? <Alert tone="info">{item.close_note}</Alert> : null}
        </CardContent>
      </Card>

      {open && manager ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("lost.outcomeTitle")}</CardTitle>
            <CardDescription>{t("lost.outcomeBody")}</CardDescription>
          </CardHeader>
          <CardContent>
            <LostOutcomeForms
              orgSlug={slug}
              itemId={item.id}
              statuses={
                status === "claimed"
                  ? ["returned", "handed_to_police"]
                  : ["claimed", "returned", "handed_to_police"]
              }
            />
          </CardContent>
        </Card>
      ) : null}

      {open && canDispose ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("lost.disposeTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <LostDisposeForm orgSlug={slug} itemId={item.id} />
          </CardContent>
        </Card>
      ) : null}

      {limited ? (
        <HousekeepingLimit failed={cover.failed} />
      ) : manager && !ownerDetails ? (
        <Alert tone="info">{t("departmentLimits.ownerDetails")}</Alert>
      ) : null}

      {ownerDetails ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("lost.ownerTitle")}</CardTitle>
            <CardDescription>{t("lost.ownerBody")}</CardDescription>
          </CardHeader>
          <CardContent>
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
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
