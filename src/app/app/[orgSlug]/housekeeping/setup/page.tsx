import type { Metadata } from "next";
import { departmentCover } from "@/core/department-kind";
import { formatLongDate } from "@/core/time";
import { getTranslations } from "next-intl/server";
import { BedDouble, LayoutList } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { HousekeepingTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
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

/** Rooms set-up for the current property (housekeeping managers). */
export default async function HousekeepingSetupPage({
  params,
}: PageProps<"/app/[orgSlug]/housekeeping/setup">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "housekeeping");
  requirePermission(ws, "housekeeping.manage");
  const t = await getTranslations("housekeeping.setup");
  const th = await getTranslations("housekeeping");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/housekeeping`;

  const [{ current }, cover] = await Promise.all([getCurrentProperty(ws), departmentCover(ws)]);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
        <EmptyState icon={BedDouble} title={th("noProperty")} />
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

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("title")}
        description={t("description")}
      />
      <HousekeepingTabs ws={ws} />
      {rooms.error ? <Alert tone="danger">{th("loadFailed")}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("settingsTitle")}</CardTitle>
          <CardDescription>{t("settingsBody")}</CardDescription>
        </CardHeader>
        <CardContent>
          <SettingsForm
            orgSlug={slug}
            locationId={current.id}
            values={{ ...settings, lostKeepDays }}
          />
        </CardContent>
      </Card>

      <section aria-labelledby="hk-types" className="flex flex-col gap-3">
        <SectionHeading
          id="hk-types"
          title={t("typesTitle")}
          description={t("typesBody")}
          count={activeTypes.length}
        />
        {options.types.length ? (
          <ListRows>
            {options.types.map((ty) => (
              <ListRow
                key={ty.id}
                href={`${base}/setup/types/${ty.id}`}
                icon={LayoutList}
                tone={ty.archived_at ? "neutral" : "accent"}
                title={ty.name}
                meta={[
                  ty.archived_at ? t("archived") : null,
                  ty.standard_minutes ? t("minutesShort", { count: ty.standard_minutes }) : null,
                  ty.clean_template_id
                    ? t("cleanWith", { name: templateName.get(ty.clean_template_id) ?? "" })
                    : t("noCleanChecklist"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            ))}
          </ListRows>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle>{t("addTypeTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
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
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="hk-rooms" className="flex flex-col gap-3">
        <SectionHeading id="hk-rooms" title={t("roomsTitle")} count={inUse.length} />
        {activeTypes.length ? (
          <Card>
            <CardHeader>
              <CardTitle>{t("addRoomsTitle")}</CardTitle>
              <CardDescription>{t("addRoomsBody")}</CardDescription>
            </CardHeader>
            <CardContent>
              <AddRoomsForm
                orgSlug={slug}
                locationId={current.id}
                types={activeTypes}
                departments={options.departments}
              />
            </CardContent>
          </Card>
        ) : (
          <p className="text-muted-foreground text-sm">{t("typeFirst")}</p>
        )}
        {inUse.length ? (
          <ListRows label={t("roomsTitle")}>
            {inUse.map((r) => (
              <ListRow
                key={r.id}
                href={`${base}/setup/rooms/${r.id}`}
                icon={BedDouble}
                title={th("roomTitle", { number: r.number })}
                meta={[
                  typeName.get(r.room_type_id),
                  r.floor ? floorLabel(r.floor, (label) => th("group", { label })) : null,
                  r.zone,
                  r.department_id ? deptName.get(r.department_id) : t("allDepartments"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            ))}
          </ListRows>
        ) : null}
        {retired.length ? (
          <>
            <h3 className="text-muted-foreground text-sm font-semibold">{t("retiredTitle")}</h3>
            <ListRows label={t("retiredTitle")}>
              {retired.map((r) => (
                <ListRow
                  key={r.id}
                  href={`${base}/setup/rooms/${r.id}`}
                  icon={BedDouble}
                  tone="neutral"
                  title={th("roomTitle", { number: r.number })}
                  meta={t("archived")}
                />
              ))}
            </ListRows>
          </>
        ) : null}
      </section>
    </div>
  );
}
