import "server-only";
import { cache } from "react";
import { activeEightySix, prepProgress } from "@/modules/fnb/rules";
import { loadEightySix, loadPrepDay } from "@/modules/fnb/data";
import { countStates, type RoomState } from "@/modules/housekeeping/constants";
import { loadBoard } from "@/modules/housekeeping/data";
import { OPEN_STATUSES } from "@/modules/maintenance/constants";
import { loadDailyCovers } from "@/modules/rota/calendar";
import { getFigures, type PmsDailyFigures } from "@/modules/pms/queries";
import { loadWaitlist } from "@/modules/spa/data";
import { departmentCover } from "@/core/department-kind";
import { isNextControlFlow } from "@/core/server-action";
import { listMyProperties } from "@/core/properties";
import { can, type Workspace } from "@/core/tenancy";
import { addDays, londonLocalToIso } from "@/core/time";
import {
  cleaningSummary,
  temperatureSummary,
  withoutElsewhere,
  type CountSummary,
} from "@/core/today";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { eventsWorkspace } from "@/modules/events/access";
import { listAccess } from "@/modules/events/reader-view";
import type { Loaded } from "../../_dashboard/data";
import { lowStock, type StockRow } from "../../_hubs/plan";
import { cardAllowed, ownItemsOnly, type DepartmentCardKey } from "./cards";

/**
 * Loaders for the department home's cards. Each checks its card's module and permission before
 * it reads, is cached for the request (cards that share a read share one query) and never
 * throws into the page: a failed read is `failed`, so the card says so instead of showing
 * nothing, 0 or "all done". Everything runs as the signed-in person under RLS. Contact details,
 * prices of events and lost-property owners are never read here.
 */
export type { Loaded };

/** The properties whose whole-property records a department's cards read. */
export type Place = {
  locationIds: readonly string[];
  /** A business-wide department of someone who works at several properties. */
  several: boolean;
};

/**
 * The department's own property, never the property chosen in the header. A business-wide
 * department uses its spa's property when it runs a spa, else every property the person works
 * at (as its rota panel does).
 */
export async function placeFor(
  ws: Workspace,
  dept: { location_id: string | null },
  spaLocationId: string | null,
): Promise<Place> {
  const own = dept.location_id ?? spaLocationId;
  if (own) return { locationIds: [own], several: false };
  const locationIds = (await listMyProperties(ws)).map((p) => p.id);
  // Without the workspace's own list, none at all means the list could not be read.
  if (!locationIds.length && ws.locations === null) throw new ReadError(null);
  return { locationIds, several: locationIds.length > 1 };
}

type DbError = { code?: string; message?: string } | null | undefined;
class ReadError extends Error {
  constructor(readonly cause: DbError) {
    super(cause?.message ?? "read failed");
  }
}

/** The rows, or a throw that `load` turns into `failed`. */
function rowsOf<T>(res: { data: T | null; error: DbError }): NonNullable<T> {
  if (res.error || res.data === null || res.data === undefined) throw new ReadError(res.error);
  return res.data;
}

/** Module helpers that flag a failure beside empty rows, not in place of them. */
function checked<T extends { failed: boolean }>(res: T): T {
  if (res.failed) throw new ReadError(null);
  return res;
}

async function load<T>(
  ws: Workspace,
  card: DepartmentCardKey,
  read: () => Promise<T>,
): Promise<Loaded<T>> {
  if (!cardAllowed(card, ws)) return { data: null, error: "hidden" };
  try {
    return { data: await read(), error: null };
  } catch (e) {
    if (isNextControlFlow(e)) throw e;
    const cause = e instanceof ReadError ? e.cause : (e as DbError);
    console.error(`department card ${card} failed`, cause?.code ?? "", cause?.message ?? "");
    return { data: null, error: "failed" };
  }
}

const dayStart = (day: string) => londonLocalToIso(`${day}T00:00`)!;
const dayEnd = (day: string) => dayStart(addDays(day, 1));

// The department's own records --------------------------------------------------------------------

export type TaskRow = { id: string; title: string; due_at: string | null };

/** The department's open tasks, or only the person's own (see `ownItemsOnly`). */
export const loadTasks = cache((ws: Workspace, deptId: string) =>
  load(ws, "tasks", async () => {
    const supabase = await createClient();
    let q = supabase
      .from("tasks")
      .select("id, title, due_at", { count: "exact" })
      .eq("organisation_id", ws.organisation.id)
      .eq("department_id", deptId)
      .eq("status", "open");
    // Mine, my role's, or ones I set (as RLS allows without tasks.manage).
    if (ownItemsOnly("tasks", ws))
      q = q.or(
        `assignee_id.eq.${ws.user.id},assigned_role_id.eq.${ws.role.id},created_by.eq.${ws.user.id}`,
      );
    const res = await q
      .order("due_at", { ascending: true, nullsFirst: false })
      .order("id")
      .limit(5);
    const rows: TaskRow[] = rowsOf(res);
    return { rows, count: res.count ?? rows.length };
  }),
);

export const loadIssues = cache((ws: Workspace, deptId: string) =>
  load(ws, "issues", async () => {
    const supabase = await createClient();
    let q = supabase
      .from("incident_reports")
      .select("id, title, reported_at", { count: "exact" })
      .eq("organisation_id", ws.organisation.id)
      .eq("department_id", deptId)
      .neq("status", "resolved");
    // Ones I reported or am handling (as RLS allows without incidents.manage).
    if (ownItemsOnly("issues", ws))
      q = q.or(`reported_by.eq.${ws.user.id},assigned_to.eq.${ws.user.id}`);
    const res = await q.order("reported_at", { ascending: false }).order("id").limit(5);
    const rows = rowsOf(res);
    return { rows, count: res.count ?? rows.length };
  }),
);

export const loadBriefings = cache((ws: Workspace, deptId: string, day: string) =>
  load(ws, "briefings", async () => {
    const supabase = await createClient();
    return rowsOf(
      await supabase
        .from("briefings")
        .select("id, title, published_at")
        .eq("organisation_id", ws.organisation.id)
        .eq("department_id", deptId)
        .eq("briefing_date", day)
        .is("archived_at", null)
        .order("published_at", { ascending: false })
        .limit(5),
    );
  }),
);

/** The latest handovers at the property for this department, or for no department. */
export const loadHandovers = cache((ws: Workspace, deptId: string, place: Place) =>
  load(ws, "handovers", async () => {
    const supabase = await createClient();
    return rowsOf(
      await supabase
        .from("handovers")
        .select("id, shift_label, department_id, submitted_at, acknowledged_at")
        .eq("organisation_id", ws.organisation.id)
        .in("location_id", [...place.locationIds])
        .or(`department_id.eq.${deptId},department_id.is.null`)
        .order("submitted_at", { ascending: false })
        .order("id")
        .limit(4),
    );
  }),
);

// Service ----------------------------------------------------------------------------------------

type CoversRead = { data: { day: string; covers: number | null }[] | null; error: DbError };

/** Forecast covers for today and tomorrow; null when nobody has entered a forecast. */
export const loadCovers = cache((ws: Workspace, place: Place, day: string) =>
  load(ws, "covers", async () => {
    const supabase = await createClient();
    const tomorrow = addDays(day, 1);
    const results = await Promise.all(
      place.locationIds.map(async (id): Promise<CoversRead> =>
        // loadDailyCovers reads the forecast itself for whole-property people, and only rota
        // managers may: for anyone else that would be "no forecast", not a refusal.
        can(ws, "rota.manage")
          ? await loadDailyCovers(supabase, ws, id, day, tomorrow)
          : await supabase.rpc("rota_covers", {
              p_org: ws.organisation.id,
              p_location: id,
              p_from: day,
              p_to: tomorrow,
            }),
      ),
    );
    const rows = results.flatMap(rowsOf);
    const total = (on: string) => {
      const typed = rows.filter((r) => r.day === on && r.covers !== null);
      return typed.length ? typed.reduce((n, r) => n + Number(r.covers), 0) : null;
    };
    return { today: total(day), tomorrow: total(tomorrow) };
  }),
);

export type EventRow = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  guests: number;
  final_guests: number | null;
  status: string;
  sheet_issued_at: string | null;
  sheet_changed_at: string | null;
};

/** How far ahead "Coming up" looks. */
export const EVENT_DAYS = 14;

/**
 * Today's events (running at any time today) and those of the next two weeks, in one read. The
 * statuses are the ones the events page lists for this person. No organiser, contact or price.
 */
export const loadEvents = cache((ws: Workspace, place: Place, day: string) =>
  load(ws, "events", async () => {
    const supabase = await createClient();
    // As on the events page: someone outside the events team reads confirmed events only.
    const cover = await departmentCover(ws);
    if (cover.failed && (can(ws, "events.manage") || can(ws, "events.sheets")))
      throw new ReadError(null);
    const as = eventsWorkspace(ws, cover, place.several ? null : (place.locationIds[0] ?? null)).ws;
    const access = {
      manager: can(as, "events.manage"),
      sheets: can(as, "events.sheets"),
      view: can(as, "events.view"),
      menu: can(as, "events.menu"),
      invoices: can(as, "events.invoices"),
    };
    const { upcomingStatuses } = listAccess(access);
    const rows = rowsOf(
      await fetchAll<EventRow>((from, to) =>
        supabase
          .from("ev_events")
          .select(
            "id, title, starts_at, ends_at, guests, final_guests, status, sheet_issued_at, sheet_changed_at",
          )
          .eq("organisation_id", ws.organisation.id)
          .in("location_id", [...place.locationIds])
          .in("status", [...upcomingStatuses, "completed"])
          .gt("ends_at", dayStart(day))
          .lt("starts_at", dayStart(addDays(day, EVENT_DAYS + 1)))
          .order("starts_at")
          .order("id")
          .range(from, to),
      ),
    );
    const isToday = (e: EventRow) => Date.parse(e.starts_at) < Date.parse(dayEnd(day));
    return {
      access,
      today: rows.filter(isToday),
      upcoming: rows.filter((e) => !isToday(e) && e.status !== "completed"),
    };
  }),
);

/** What is off the menu now, kitchen and bar. */
export const loadOffNow = cache((ws: Workspace, place: Place) =>
  load(ws, "eighty_six", async () => {
    const supabase = await createClient();
    const boards = await Promise.all(
      place.locationIds.map((id) => loadEightySix(ws, supabase, id).then(checked)),
    );
    return activeEightySix(boards.flatMap((b) => b.rows));
  }),
);

/** Today's prep for this kitchen (its own tasks and those given to no department); null: no list. */
export const loadPrep = cache((ws: Workspace, deptId: string, place: Place, day: string) =>
  load(ws, "prep", async () => {
    const supabase = await createClient();
    const days = await Promise.all(
      place.locationIds.map((id) => loadPrepDay(ws, supabase, id, day).then(checked)),
    );
    if (days.every((d) => d.lists.length === 0)) return null;
    const tasks = days
      .flatMap((d) => d.tasks)
      .filter((t) => t.department_id === deptId || t.department_id === null);
    return {
      ...prepProgress(tasks),
      shared: tasks.some((t) => t.department_id === null),
      next: tasks
        .filter((t) => t.status === "to_do" || t.status === "doing")
        .slice(0, 3)
        .map((t) => ({ id: t.id, name: t.name })),
    };
  }),
);

/** The equipment at the person's properties that belongs to a department. */
const loadEquipmentHomes = cache(async (org: string) =>
  rowsOf(await (await createClient()).rpc("fs_equipment_departments", { p_organisation_id: org })),
);

/**
 * Whether the department has checked equipment of its own, so its page gets the food safety card.
 * True when that cannot be read: the card then says so.
 */
export async function hasOwnEquipment(ws: Workspace, deptId: string): Promise<boolean> {
  if (!cardAllowed("food_safety", ws)) return false;
  if (!can(ws, "food_safety.record") && !can(ws, "food_safety.manage")) return false;
  try {
    return (await loadEquipmentHomes(ws.organisation.id)).some(
      (h) => h.in_use && h.department_id === deptId,
    );
  } catch (e) {
    if (isNextControlFlow(e)) throw e;
    return true;
  }
}

export type FoodSafetyDue = {
  temperatures: CountSummary;
  /** Null outside the kitchen, whose schedule it is. */
  cleaning: CountSummary | null;
  /** Equipment counted in another department instead. */
  elsewhere: number;
  /** Names of equipment with no reading today. */
  unchecked: string[];
};

/**
 * Temperatures and cleaning due today; `hidden` for someone who may not record them. A kitchen has
 * the cleaning, its own equipment and the equipment of no department; any other department only
 * its own equipment.
 */
export const loadFoodSafetyDue = cache(
  async (
    ws: Workspace,
    deptId: string,
    kitchen: boolean,
    place: Place,
    day: string,
  ): Promise<Loaded<FoodSafetyDue>> => {
    if (!can(ws, "food_safety.record") && !can(ws, "food_safety.manage"))
      return { data: null, error: "hidden" };
    return load(ws, "food_safety", async () => {
      const supabase = await createClient();
      const org = ws.organisation.id;
      const ids = [...place.locationIds];
      const [allEquipment, allLogs, cleaning, homes] = await Promise.all([
        supabase
          .from("fs_equipment")
          .select("id, name")
          .eq("organisation_id", org)
          .in("location_id", ids)
          .is("archived_at", null)
          .order("name")
          .order("id")
          .limit(1000)
          .then(rowsOf),
        fetchAll<{ id: string; equipment_id: string; in_range: boolean }>((from, to) =>
          supabase
            .from("fs_temperature_logs")
            .select("id, equipment_id, in_range")
            .eq("organisation_id", org)
            .in("location_id", ids)
            .gte("recorded_at", dayStart(day))
            .lt("recorded_at", dayEnd(day))
            .order("id")
            .range(from, to),
        ).then(rowsOf),
        kitchen
          ? supabase
              .rpc("fs_cleaning_schedule", { p_org: org, p_from: day, p_to: day })
              .then(rowsOf)
          : null,
        loadEquipmentHomes(org),
      ]);
      const own = new Set(
        homes.filter((h) => h.department_id === deptId).map((h) => h.equipment_id),
      );
      const { equipment, logs, left } = kitchen
        ? withoutElsewhere(allEquipment, allLogs, homes, (h) => h.department_id !== deptId)
        : {
            equipment: allEquipment.filter((e) => own.has(e.id)),
            logs: allLogs.filter((l) => own.has(l.equipment_id)),
            left: 0,
          };
      const logged = new Set(logs.map((l) => l.equipment_id));
      return {
        temperatures: temperatureSummary(
          equipment.map((e) => e.id),
          logs,
        ),
        cleaning:
          cleaning &&
          cleaningSummary(
            cleaning.filter((c) => ids.includes(c.location_id) && c.period_end >= day),
          ),
        elsewhere: left,
        unchecked: equipment.filter((e) => !logged.has(e.id)).map((e) => e.name),
      };
    });
  },
);

/** Items at or below their reorder level, how many items there are and how many have no level. */
export const loadLowStock = cache((ws: Workspace, place: Place) =>
  load(ws, "stock", async () => {
    const supabase = await createClient();
    const items = rowsOf(
      await fetchAll<StockRow & { unit: string }>((from, to) =>
        supabase
          .from("st_items")
          .select("id, name, unit, on_hand, reorder_level")
          .eq("organisation_id", ws.organisation.id)
          .in("location_id", [...place.locationIds])
          .is("archived_at", null)
          .order("name")
          .order("id")
          .range(from, to),
      ),
    );
    return {
      low: lowStock(items),
      total: items.length,
      noLevel: items.filter((i) => i.reorder_level === null).length,
    };
  }),
);

/** Refusals recorded today that the person may see: all with fnb.refusals_view, else their own. */
export const loadRefusalsToday = cache((ws: Workspace, place: Place, day: string) =>
  load(ws, "refusals", async () => {
    const supabase = await createClient();
    const rows = rowsOf(
      await supabase
        .from("fnb_refusals")
        .select("id, reviewed_at")
        .eq("organisation_id", ws.organisation.id)
        .in("location_id", [...place.locationIds])
        .gte("occurred_at", dayStart(day))
        .lt("occurred_at", dayEnd(day))
        .limit(1000),
    );
    return { count: rows.length, toReview: rows.filter((r) => !r.reviewed_at).length };
  }),
);

// Rooms and the hotel ----------------------------------------------------------------------------

/**
 * Rooms by state. A housekeeping department counts its own rooms and those with no department;
 * other kinds (reception) count every room the person may see.
 */
export const loadRooms = cache((ws: Workspace, deptId: string, ownOnly: boolean, place: Place) =>
  load(ws, "rooms", async () => {
    const supabase = await createClient();
    const boards = await Promise.all(
      place.locationIds.map((id) => loadBoard(ws, supabase, id).then(checked)),
    );
    const counts: Record<RoomState, number> = {
      out_of_order: 0,
      dirty: 0,
      in_progress: 0,
      to_inspect: 0,
      ready: 0,
    };
    let total = 0;
    let shared = false;
    for (const b of boards) {
      const rooms = b.rooms.filter(
        (r) => !ownOnly || r.department_id === deptId || r.department_id === null,
      );
      total += rooms.length;
      shared ||= rooms.some((r) => r.department_id !== deptId);
      const own = countStates(rooms, b.settings.inspectionRequired);
      for (const k of Object.keys(counts) as RoomState[]) counts[k] += own[k];
    }
    return { total, counts, shared };
  }),
);

/** Items still held, soonest keeping date first. Never the owner's details or the description. */
export const loadLostHeld = cache((ws: Workspace, place: Place) =>
  load(ws, "lost_property", async () => {
    const supabase = await createClient();
    const res = await supabase
      .from("hk_lost_items")
      .select("id, category, found_at, dispose_after", { count: "exact" })
      .eq("organisation_id", ws.organisation.id)
      .in("location_id", [...place.locationIds])
      .eq("status", "held")
      .order("dispose_after")
      .order("id")
      .limit(4);
    const rows = rowsOf(res);
    return { rows, count: res.count ?? rows.length };
  }),
);

/**
 * The hotel's figures for today. `connected` is false when nothing has arrived in the last
 * week either: someone without pms.manage cannot see the connection itself.
 */
export const loadHotelToday = cache((ws: Workspace, place: Place, day: string) =>
  load(ws, "arrivals", async () => {
    const rows = await getFigures(
      ws.organisation.id,
      [...place.locationIds],
      addDays(day, -7),
      day,
    );
    return {
      connected: rows.length > 0,
      today: rows.filter((r): r is PmsDailyFigures => r.day === day),
    };
  }),
);

// Maintenance ------------------------------------------------------------------------------------

export type JobRow = {
  id: string;
  title: string;
  priority: string;
  status: string;
  due_on: string | null;
};
const JOB_COLUMNS = "id, title, priority, status, due_on";

/** Open jobs that are urgent or past their due date, most urgent first. */
export const loadUrgentJobs = cache((ws: Workspace, place: Place, day: string) =>
  load(ws, "jobs", async () => {
    const supabase = await createClient();
    const rows: JobRow[] = rowsOf(
      await fetchAll<JobRow>((from, to) =>
        supabase
          .from("mt_jobs")
          .select(JOB_COLUMNS)
          .eq("organisation_id", ws.organisation.id)
          .in("location_id", [...place.locationIds])
          .in("status", [...OPEN_STATUSES])
          .or(`priority.eq.urgent,due_on.lt.${day}`)
          .order("due_on", { nullsFirst: false })
          .order("id")
          .range(from, to),
      ),
    );
    return [...rows].sort(
      (a, b) => Number(b.priority === "urgent") - Number(a.priority === "urgent"),
    );
  }),
);

/** Faults housekeeping reported from its rooms and still open. */
export const loadRoomFaults = cache((ws: Workspace, place: Place) =>
  load(ws, "faults", async () => {
    const supabase = await createClient();
    const res = await supabase
      .from("mt_jobs")
      .select(JOB_COLUMNS, { count: "exact" })
      .eq("organisation_id", ws.organisation.id)
      .in("location_id", [...place.locationIds])
      .eq("kind", "fault")
      .eq("source_type", "housekeeping")
      .in("status", [...OPEN_STATUSES])
      .order("reported_at", { ascending: false })
      .order("id")
      .limit(4);
    const rows: JobRow[] = rowsOf(res);
    return { rows, count: res.count ?? rows.length };
  }),
);

/** Equipment whose next service is overdue or due within two weeks. */
export const loadServicesDue = cache((ws: Workspace, place: Place, day: string) =>
  load(ws, "services", async () => {
    const supabase = await createClient();
    const res = await supabase
      .from("mt_assets")
      .select("id, name, next_service_on", { count: "exact" })
      .eq("organisation_id", ws.organisation.id)
      .in("location_id", [...place.locationIds])
      .is("archived_at", null)
      .lte("next_service_on", addDays(day, 14))
      .order("next_service_on")
      .order("id")
      .limit(4);
    const rows = rowsOf(res);
    return { rows, count: res.count ?? rows.length };
  }),
);

// Spa --------------------------------------------------------------------------------------------

/** Guests waiting for a day, from today on, without their contact details. */
export const loadSpaWaiting = cache((ws: Workspace, locationId: string, day: string) =>
  load(ws, "spa_waitlist", async () => {
    const supabase = await createClient();
    return checked(await loadWaitlist(ws, supabase, locationId, day, false, false)).entries;
  }),
);

/** Bookings charged to a room and not yet posted to the hotel bill. */
export const loadSpaCharges = cache((ws: Workspace, locationId: string) =>
  load(ws, "spa_charges", async () => {
    const supabase = await createClient();
    return rowsOf(
      await supabase.rpc("spa_to_post", {
        p_org: ws.organisation.id,
        p_location: locationId,
      }),
    );
  }),
);
