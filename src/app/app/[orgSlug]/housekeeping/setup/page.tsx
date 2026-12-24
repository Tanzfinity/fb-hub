import type { Metadata } from "next";
import { departmentCover } from "@/core/department-kind";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { HousekeepingTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { housekeepingAccess } from "@/modules/housekeeping/access";
import { HousekeepingLimitPage } from "@/modules/housekeeping/components/housekeeping-limit";
import { compareRoomNumbers, floorLabel } from "@/modules/housekeeping/constants";
import {
  AddRoomsForm,
  RoomTypeForm,
  SettingsForm,
} from "@/modules/housekeeping/components/setup-forms";
import { loadLostKeepDays, loadSettings, loadSetupOptions } from "@/modules/housekeeping/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("housekeeping.setup");
  return { title: t("title") };
}

type RoomRow = {
  id: string;
  number: string;
  floor: string | null;
  zone: string | null;
  room_type_id: string;
  department_id: string | null;
  archived_at: string | null;
};

const TABS = ["settings", "types", "rooms"] as const;

/**
 * Rooms set-up for the current property (housekeeping managers): one part at a time (`?tab=`), and
 * the add forms open from the button (`?new=1`).
 */
export default async function HousekeepingSetupPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/housekeeping/setup">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const tab = TABS.find((x) => x === sp.tab) ?? "settings";
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "housekeeping");
  requirePermission(ws, "housekeeping.manage");
  const t = await getTranslations("housekeeping.setup");
  const th = await getTranslations("housekeeping");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/housekeeping`;
  const setup = `${base}/setup`;

  const [{ current }, cover] = await Promise.all([getCurrentProperty(ws), departmentCover(ws)]);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <EmptyState title={th("noProperty")} />
      </div>
    );
  }
  if (housekeepingAccess(ws, cover, current.id).limited)
    return <HousekeepingLimitPage title={t("title")} back={base} failed={cover.failed} />;
  const supabase = await createClient();
  const [options, { settings }, lostKeepDays, rooms] = await Promise.all([
    loadSetupOptions(ws, supabase, current.id),
    loadSettings(ws, supabase, current.id),
    loadLostKeepDays(ws, supabase, current.id),
    fetchAll<RoomRow>((from, to) =>
      supabase
        .from("hk_rooms")
        .select("id, number, floor, zone, room_type_id, department_id, archived_at")
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", current.id)
        .order("number")
        .order("id")
        .range(from, to),
    ),
  ]);
  const activeTypes = options.types.filter((ty) => !ty.archived_at);
  const typeName = new Map(options.types.map((ty) => [ty.id, ty.name]));
  const deptName = new Map(options.departments.map((d) => [d.id, d.name]));
  const templateName = new Map((options.templates ?? []).map((c) => [c.id, c.name]));
  const sorted = [...(rooms.data ?? [])].sort((a, b) => compareRoomNumbers(a.number, b.number));
  const inUse = sorted.filter((r) => !r.archived_at);
  const retired = sorted.filter((r) => r.archived_at);

  const adding = sp.new === "1" && (tab === "types" || (tab === "rooms" && activeTypes.length > 0));
  const addLabel =
    tab === "types"
      ? t("addTypeTitle")
      : tab === "rooms" && activeTypes.length
        ? t("addRoomsTitle")
        : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          addLabel && !adding ? (
            <Button asChild>
              <Link href={`${setup}?tab=${tab}&new=1`}>{addLabel}</Link>
            </Button>
          ) : undefined
        }
      />
      <HousekeepingTabs ws={ws} />
      {rooms.error ? <Alert tone="danger">{th("loadFailed")}</Alert> : null}
      <LinkTabs
        label={t("title")}
        tabs={TABS.map((x) => ({
          href: `${setup}?tab=${x}`,
          label: t(`tabs.${x}`),
          active: x === tab,
        }))}
      />

      {tab === "settings" ? (
        <TintBox
          heading="h2"
          tone="peach"
          title={t("settingsTitle")}
          description={t("settingsBody")}
        >
          <BoxBody>
            <SettingsForm
              orgSlug={slug}
              locationId={current.id}
              values={{ ...settings, lostKeepDays }}
            />
          </BoxBody>
        </TintBox>
      ) : null}

      {adding && addLabel ? (
        <TintBox
          heading="h2"
          tone="mauve"
          title={addLabel}
          description={tab === "rooms" ? t("addRoomsBody") : undefined}
        >
          <BoxBody>
            {tab === "types" ? (
              <RoomTypeForm
                orgSlug={slug}
                locationId={current.id}
                templates={options.templates}
                values={{
                  id: null,
                  name: "",
                  clean_template_id: null,
                  inspect_template_id: null,
                  standard_minutes: null,
                }}
              />
            ) : (
              <AddRoomsForm
                orgSlug={slug}
                locationId={current.id}
                types={activeTypes}
                departments={options.departments}
              />
            )}
            <Button asChild variant="secondary" className="self-start">
              <Link href={`${setup}?tab=${tab}`}>{tc("cancel")}</Link>
            </Button>
          </BoxBody>
        </TintBox>
      ) : null}

      {tab === "types" ? (
        <ListRows title={t("typesTitle")} description={t("typesBody")} count={activeTypes.length}>
          {options.types.length === 0 ? (
            <EmptyState title={t("typeFirst")} />
          ) : (
            options.types.map((ty) => (
              <ListRow
                key={ty.id}
                href={`${setup}/types/${ty.id}`}
                title={ty.name}
                meta={[
                  ty.standard_minutes ? t("minutesShort", { count: ty.standard_minutes }) : null,
                  ty.clean_template_id
                    ? t("cleanWith", { name: templateName.get(ty.clean_template_id) ?? "" })
                    : t("noCleanChecklist"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                status={ty.archived_at ? { label: t("archived"), tone: "neutral" } : undefined}
              />
            ))
          )}
        </ListRows>
      ) : null}

      {tab === "rooms" ? (
        <ListRows title={t("roomsTitle")} count={inUse.length}>
          {sorted.length === 0 ? (
            <EmptyState title={activeTypes.length ? th("noRooms") : t("typeFirst")} />
          ) : (
            [...inUse, ...retired].map((r) => (
              <ListRow
                key={r.id}
                href={`${setup}/rooms/${r.id}`}
                title={th("roomTitle", { number: r.number })}
                meta={
                  r.archived_at
                    ? undefined
                    : [
                        typeName.get(r.room_type_id),
                        r.floor ? floorLabel(r.floor, (label) => th("group", { label })) : null,
                        r.zone,
                        r.department_id ? deptName.get(r.department_id) : t("allDepartments"),
                      ]
                        .filter(Boolean)
                        .join(" · ")
                }
                status={r.archived_at ? { label: t("archived"), tone: "neutral" } : undefined}
              />
            ))
          )}
        </ListRows>
      ) : null}
    </div>
  );
}
