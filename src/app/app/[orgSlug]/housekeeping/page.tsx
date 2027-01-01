import type { Metadata } from "next";
import { departmentCover } from "@/core/department-kind";
import { OtherPropertyLine } from "@/components/other-property-line";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { PageHeader } from "@/components/app-shell/page-header";
import { HousekeepingTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { listFormerPeople, listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { housekeepingAccess } from "@/modules/housekeeping/access";
import { HousekeepingLimit } from "@/modules/housekeeping/components/housekeeping-limit";
import {
  BOARD_FILTERS,
  STATE_TONE,
  countStates,
  filterRooms,
  floorLabel,
  groupRooms,
  roomState,
  sortRooms,
  type BoardFilter,
} from "@/modules/housekeeping/constants";
import { loadBoard } from "@/modules/housekeeping/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("housekeeping");
  return { title: t("title") };
}

export default async function HousekeepingBoardPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/housekeeping">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const signedIn = await getWorkspace(orgSlug);
  requireModule(signedIn, "housekeeping");
  const t = await getTranslations("housekeeping");
  const base = `/app/${signedIn.organisation.slug}/housekeeping`;
  const requested = typeof sp.show === "string" ? sp.show : "";
  const filter: BoardFilter = (BOARD_FILTERS as readonly string[]).includes(requested)
    ? (requested as BoardFilter)
    : "all";

  const [{ current }, cover] = await Promise.all([
    getCurrentProperty(signedIn),
    departmentCover(signedIn),
  ]);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <EmptyState title={t("noProperty")} />
      </div>
    );
  }

  const { ws, limited } = housekeepingAccess(signedIn, cover, current.id);
  const manager = can(ws, "housekeeping.manage");
  const supabase = await createClient();
  const [{ rooms, settings, failed }, team, former] = await Promise.all([
    loadBoard(ws, supabase, current.id),
    listTeam(ws),
    listFormerPeople(ws),
  ]);
  const nameOf = new Map([...former, ...team].map((m) => [m.membershipId, m.name]));
  const required = settings.inspectionRequired;
  const shown = sortRooms(filterRooms(rooms, filter, ws.membershipId, required));
  const groups = groupRooms(shown);
  const counts = countStates(rooms, required);
  const countFor: Record<BoardFilter, number> = {
    all: rooms.length,
    mine: rooms.filter((r) => r.assigned_to === ws.membershipId).length,
    dirty: counts.dirty + counts.in_progress,
    inspect: rooms.filter((r) => r.cleanliness === "clean" && r.service === "in_service").length,
    ready: counts.ready,
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("summary", { ready: counts.ready, total: rooms.length })}
      />
      <HousekeepingTabs ws={ws} />
      {!failed && rooms.length === 0 ? <OtherPropertyLine ws={ws} what="rooms" /> : null}
      {limited ? <HousekeepingLimit failed={cover.failed} /> : null}

      {failed ? <Alert tone="danger">{t("loadFailed")}</Alert> : null}

      {rooms.length === 0 ? (
        <EmptyState
          title={t("noRooms")}
          body={manager ? t("noRoomsManager") : t("noRoomsBody")}
          action={
            manager ? (
              <Button asChild>
                <Link href={`${base}/setup?tab=types`}>{t("setUpRooms")}</Link>
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          <LinkTabs
            label={t("filtersLabel")}
            tabs={BOARD_FILTERS.map((f) => ({
              href: f === "all" ? base : `${base}?show=${f}`,
              label: t(`filters.${f}`, { count: countFor[f] }),
              active: f === filter,
            }))}
          />
          {!required ? <p className="text-muted-foreground text-sm">{t("inspectionOff")}</p> : null}

          <ListRows title={t("roomsBox")} count={shown.length}>
            {shown.length === 0 ? (
              <EmptyState title={t("noneInFilter")} />
            ) : (
              groups.flatMap((g) => [
                <li key={`${g.kind ?? "none"}:${g.label ?? ""}`} className="bg-surface-muted">
                  <h3 className="flex justify-between gap-3 px-5 py-2 font-semibold">
                    {g.kind === "floor" && g.label
                      ? floorLabel(g.label, (label) => t("group", { label }))
                      : (g.label ?? t("noFloor"))}
                    <span className="text-muted-foreground tabular-nums">{g.rooms.length}</span>
                  </h3>
                </li>,
                ...g.rooms.map((r) => {
                  const state = roomState(r, required);
                  return (
                    <ListRow
                      key={r.room_id}
                      href={`${base}/rooms/${r.room_id}`}
                      title={t("roomTitle", { number: r.number })}
                      fullTitle
                      phoneFit
                      meta={[
                        r.room_type_name,
                        t(`occupancy.${r.occupancy}` as "occupancy.vacant"),
                        r.assigned_to
                          ? (nameOf.get(r.assigned_to) ?? t("assignedSomeone"))
                          : t("unassigned"),
                        r.priority > 0 ? t(`priorities.p${r.priority}` as "priorities.p1") : null,
                        r.note,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      status={{ label: t(`states.${state}`), tone: STATE_TONE[state] }}
                    />
                  );
                }),
              ])
            )}
          </ListRows>
        </>
      )}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
