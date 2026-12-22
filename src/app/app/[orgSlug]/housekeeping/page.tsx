import type { Metadata } from "next";
import { departmentCover } from "@/core/department-kind";
import { formatLongDate } from "@/core/time";
import { getTranslations } from "next-intl/server";
import { BedDouble, Settings2 } from "lucide-react";
import Link from "@/components/ui/link";
import { PageHeader } from "@/components/app-shell/page-header";
import { HousekeepingTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { listTeam } from "@/core/people";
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

/** The ListRow icon tone for each room state (the word in the pill carries the meaning). */
const ROW_TONE = {
  out_of_order: "neutral",
  dirty: "danger",
  in_progress: "warning",
  to_inspect: "accent",
  ready: "accent",
} as const;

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
        <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
        <EmptyState icon={BedDouble} title={t("noProperty")} />
      </div>
    );
  }

  const { ws, limited } = housekeepingAccess(signedIn, cover, current.id);
  const manager = can(ws, "housekeeping.manage");
  const supabase = await createClient();
  const [{ rooms, settings, failed }, team] = await Promise.all([
    loadBoard(ws, supabase, current.id),
    listTeam(ws),
  ]);
  const nameOf = new Map(team.map((m) => [m.membershipId, m.name]));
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
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("title")}
        description={t("summary", { ready: counts.ready, total: rooms.length })}
        actions={
          manager ? (
            <Button asChild variant="secondary">
              <Link href={`${base}/setup`}>
                <Settings2 aria-hidden />
                {t("setUpRooms")}
              </Link>
            </Button>
          ) : null
        }
      />
      <HousekeepingTabs ws={ws} />
      {limited ? <HousekeepingLimit failed={cover.failed} /> : null}

      {failed ? <Alert tone="danger">{t("loadFailed")}</Alert> : null}

      {rooms.length === 0 ? (
        <EmptyState
          icon={BedDouble}
          title={t("noRooms")}
          body={manager ? t("noRoomsManager") : t("noRoomsBody")}
          action={
            manager ? (
              <Button asChild variant="accent">
                <Link href={`${base}/setup`}>{t("setUpRooms")}</Link>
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

          {shown.length === 0 ? (
            <EmptyState icon={BedDouble} title={t("noneInFilter")} />
          ) : (
            groups.map((g, i) => {
              const id = `hk-group-${i}`;
              return (
                <section
                  key={`${g.kind ?? "none"}:${g.label ?? ""}`}
                  aria-labelledby={id}
                  className="flex flex-col gap-3"
                >
                  <SectionHeading
                    id={id}
                    title={
                      g.kind === "floor" && g.label
                        ? floorLabel(g.label, (label) => t("group", { label }))
                        : (g.label ?? t("noFloor"))
                    }
                    count={g.rooms.length}
                  />
                  <ListRows>
                    {g.rooms.map((r) => {
                      const state = roomState(r, required);
                      const meta = [
                        r.room_type_name,
                        t(`occupancy.${r.occupancy}` as "occupancy.vacant"),
                        r.assigned_to
                          ? (nameOf.get(r.assigned_to) ?? t("assignedSomeone"))
                          : t("unassigned"),
                        r.priority > 0 ? t(`priorities.p${r.priority}` as "priorities.p1") : null,
                        r.note,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <ListRow
                          key={r.room_id}
                          href={`${base}/rooms/${r.room_id}`}
                          icon={BedDouble}
                          tone={ROW_TONE[state]}
                          title={t("roomTitle", { number: r.number })}
                          meta={meta}
                          status={{ label: t(`states.${state}`), tone: STATE_TONE[state] }}
                        />
                      );
                    })}
                  </ListRows>
                </section>
              );
            })
          )}
        </>
      )}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
