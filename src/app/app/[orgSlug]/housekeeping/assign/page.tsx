import type { Metadata } from "next";
import { departmentCover } from "@/core/department-kind";
import { formatLongDate } from "@/core/time";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { BedDouble } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { HousekeepingTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import { LinkTabs } from "@/components/ui/link-tabs";
import { SectionHeading } from "@/components/ui/section-heading";
import { listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { housekeepingAccess } from "@/modules/housekeeping/access";
import { HousekeepingLimitPage } from "@/modules/housekeeping/components/housekeeping-limit";
import { planRooms } from "@/modules/housekeeping/actions";
import {
  PRIORITIES,
  STATE_TONE,
  filterRooms,
  floorLabel,
  groupRooms,
  roomState,
  sortRooms,
} from "@/modules/housekeeping/constants";
import { loadBoard } from "@/modules/housekeeping/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("housekeeping.assign");
  return { title: t("title") };
}

/** Assign several rooms at once (inspectors). Plain checkboxes: works without JavaScript. */
export default async function AssignRoomsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/housekeeping/assign">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const signedIn = await getWorkspace(orgSlug);
  requireModule(signedIn, "housekeeping");
  if (!can(signedIn, "housekeeping.inspect") && !can(signedIn, "housekeeping.manage")) notFound();
  const t = await getTranslations("housekeeping");
  const base = `/app/${signedIn.organisation.slug}/housekeeping`;
  const all = sp.show === "all";

  const [{ current }, cover] = await Promise.all([
    getCurrentProperty(signedIn),
    departmentCover(signedIn),
  ]);
  if (!current) notFound();
  const { ws } = housekeepingAccess(signedIn, cover, current.id);
  if (!can(ws, "housekeeping.inspect"))
    return <HousekeepingLimitPage title={t("assign.title")} back={base} failed={cover.failed} />;
  const supabase = await createClient();
  const [{ rooms, settings, failed }, { data: assignees }, team] = await Promise.all([
    loadBoard(ws, supabase, current.id),
    supabase.rpc("hk_assignees", { p_org: ws.organisation.id, p_location_id: current.id }),
    listTeam(ws),
  ]);
  const nameOf = new Map(team.map((m) => [m.membershipId, m.name]));
  const shown = sortRooms(
    all ? rooms : filterRooms(rooms, "dirty", ws.membershipId, settings.inspectionRequired),
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("assign.title")}
        description={t("assign.description")}
      />
      <HousekeepingTabs ws={ws} />
      {failed ? <Alert tone="danger">{t("loadFailed")}</Alert> : null}
      <LinkTabs
        label={t("filtersLabel")}
        tabs={[
          { href: `${base}/assign`, label: t("assign.needCleaning"), active: !all },
          { href: `${base}/assign?show=all`, label: t("assign.allRooms"), active: all },
        ]}
      />
      {shown.length === 0 ? (
        <EmptyState icon={BedDouble} title={t("noneInFilter")} />
      ) : (
        <ActionForm action={planRooms}>
          <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
          {groupRooms(shown).map((g, i) => (
            <fieldset key={`${g.kind ?? "none"}:${g.label ?? ""}`} className="flex flex-col gap-3">
              <legend className="sr-only">
                {g.kind === "floor" && g.label
                  ? floorLabel(g.label, (label) => t("group", { label }))
                  : (g.label ?? t("noFloor"))}
              </legend>
              <SectionHeading
                id={`hk-assign-${i}`}
                title={
                  g.kind === "floor" && g.label
                    ? floorLabel(g.label, (label) => t("group", { label }))
                    : (g.label ?? t("noFloor"))
                }
                count={g.rooms.length}
              />
              <Card>
                <CardContent className="p-0">
                  <ul className="divide-border divide-y">
                    {g.rooms.map((r) => {
                      const state = roomState(r, settings.inspectionRequired);
                      const id = `hk-room-${r.room_id}`;
                      return (
                        <li key={r.room_id}>
                          <label
                            htmlFor={id}
                            className="hover:bg-surface-muted flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3"
                          >
                            <input
                              id={id}
                              type="checkbox"
                              name="roomIds"
                              value={r.room_id}
                              className="accent-primary size-5 shrink-0"
                            />
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="text-sm font-semibold">
                                {t("roomTitle", { number: r.number })}
                              </span>
                              <span className="text-muted-foreground truncate text-[13px]">
                                {[
                                  r.room_type_name,
                                  t(`occupancy.${r.occupancy}` as "occupancy.vacant"),
                                  r.assigned_to
                                    ? (nameOf.get(r.assigned_to) ?? t("assignedSomeone"))
                                    : t("unassigned"),
                                ].join(" · ")}
                              </span>
                            </span>
                            <Badge tone={STATE_TONE[state]}>{t(`states.${state}`)}</Badge>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </CardContent>
              </Card>
            </fieldset>
          ))}
          <Card>
            <CardContent className="flex flex-col gap-4 pt-5 sm:pt-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="hk-assign-to" label={t("assign.assignTo")}>
                  <Select name="assignee" defaultValue="keep">
                    <option value="keep">{t("assign.keep")}</option>
                    <option value="none">{t("unassigned")}</option>
                    {(assignees ?? []).map((a) => (
                      <option key={a.membership_id} value={a.membership_id}>
                        {a.on_shift ? t("assign.onShiftName", { name: a.name }) : a.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="hk-assign-priority" label={t("room.priority")}>
                  <Select name="priority" defaultValue="">
                    <option value="">{t("assign.keepPriority")}</option>
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {t(`priorities.p${p}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              {(assignees ?? []).length === 0 ? (
                <p className="text-muted-foreground text-sm">{t("assign.noAssignees")}</p>
              ) : null}
              <SubmitButton className="w-full sm:w-auto sm:self-start">
                {t("assign.submit")}
              </SubmitButton>
            </CardContent>
          </Card>
        </ActionForm>
      )}
    </div>
  );
}
