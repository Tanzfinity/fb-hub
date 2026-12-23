import "server-only";
import { worksAt } from "@/core/property-limits";
import { createClient } from "@/lib/supabase/server";
import { can, type Workspace } from "@/core/tenancy";
import { addDays, londonLocalToIso } from "@/core/time";
import { loadDailyCovers } from "@/modules/rota/calendar";
import {
  checklistSummary,
  cleaningSummary,
  temperatureSummary,
  withoutElsewhere,
  type EquipmentHome,
  type CountSummary,
} from "@/core/today";
import { getTodaysChecklists } from "@/components/overview/todays-checklists";
import { gates } from "../_dashboard/gates";
import {
  hubPlan,
  lowStock,
  type HubGates,
  type HubKind,
  type HubPlan,
  type StockRow,
} from "./plan";
import { prepProgress } from "@/modules/fnb/rules";

/** Who may see each part of a hub: the module on and the same permission as its page. */
export function hubGates(ws: Workspace): HubGates {
  const on = (m: Parameters<Workspace["enabledModules"]["has"]>[0]) => ws.enabledModules.has(m);
  return {
    checks: gates.checksToday(ws),
    foodSafety:
      on("food_safety") && (can(ws, "food_safety.record") || can(ws, "food_safety.manage")),
    incidents: on("incidents"),
    handovers: on("handovers"),
    shifts: gates.shifts(ws),
    covers: gates.covers(ws),
    events: gates.events(ws),
    stock: on("stock") && (can(ws, "stock.count") || can(ws, "stock.manage")),
    // Waste and deliveries: every holder records them at their property, whatever the department;
    // costs are not on this page.
    stockManage: on("stock") && can(ws, "stock.manage"),
    allergens: gates.allergens(ws),
    prep: on("daily_operations") && (can(ws, "fnb.prep") || can(ws, "fnb.prep_manage")),
    eightySix: on("daily_operations"),
    refusals:
      on("daily_operations") && (can(ws, "fnb.refusals_record") || can(ws, "fnb.refusals_view")),
  };
}

export type HubData = {
  plan: HubPlan;
  failed: boolean;
  checks: {
    summary: CountSummary;
    rows: { id: string; name: string; done: boolean; overdue: boolean }[];
  } | null;
  temperatures: CountSummary | null;
  /** Equipment that belongs to a department outside the kitchen, so not in `temperatures`. */
  temperaturesElsewhere: number;
  cleaning: CountSummary | null;
  deliveries: { id: string; label: string; at: string; problem: boolean }[] | null;
  issues: { id: string; title: string; severity: string; reported_at: string }[] | null;
  team: { people: number; shifts: number; open: number } | null;
  covers: number | null | undefined;
  events: { id: string; title: string; starts_at: string; guests: number }[] | null;
  stock: StockRow[] | null;
  recipes: { approved: number; total: number } | null;
  /** Today's prep tasks; null when today has no list. */
  prep: { done: number; open: number; total: number } | null;
  /** Items 86 now (the kitchen and bar hubs show their own area). */
  eightySix: { id: string; name: string; area: string; marked_at: string }[] | null;
  /** Refusals recorded today that the person can see (their own, or all for managers). */
  refusals: number | null;
  /** The count is only the person's own: the full log belongs to the bar and the restaurant. */
  refusalsOwn: boolean;
};

type Result<T> = { data: T | null; error?: unknown };
const skip = <T>(): Promise<Result<T>> => Promise.resolve({ data: null });

/**
 * Reads one hub's figures for one property and today (Europe/London), in parallel, as the
 * signed-in person (RLS). Only the parts the plan shows are read. A failed read sets `failed`
 * so the page never shows a failure as "nothing to do".
 */
export async function loadHub(
  ws: Workspace,
  kind: HubKind,
  loc: string,
  today: string,
): Promise<HubData> {
  const plan = hubPlan(kind, hubGates(ws));
  const want = new Set<string>([...plan.kpis, ...plan.cards]);
  const org = ws.organisation.id;
  const dayStart = londonLocalToIso(`${today}T00:00`)!;
  const dayEnd = londonLocalToIso(`${addDays(today, 1)}T00:00`)!;
  const log =
    want.has("refusals") && can(ws, "fnb.refusals_view")
      ? await worksAt(ws, "refusals", loc)
      : { covered: false, failed: false };
  const supabase = await createClient();
  const temps = want.has("temperatures");

  const [
    checks,
    equipment,
    logs,
    cleaning,
    fsDeliveries,
    stDeliveries,
    issues,
    shifts,
    forecast,
    events,
    stock,
    dishes,
    approved,
    prepTasks,
    eightySix,
    refusals,
    homes,
  ] = await Promise.all([
    want.has("checks") ? getTodaysChecklists(org) : skip(),
    temps
      ? supabase
          .from("fs_equipment")
          .select("id")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .is("archived_at", null)
          .limit(1000)
      : skip<{ id: string }[]>(),
    temps
      ? supabase
          .from("fs_temperature_logs")
          .select("equipment_id, in_range")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .gte("recorded_at", dayStart)
          .lt("recorded_at", dayEnd)
          .limit(1000)
      : skip<{ equipment_id: string; in_range: boolean }[]>(),
    want.has("cleaning")
      ? supabase.rpc("fs_cleaning_schedule", { p_org: org, p_from: today, p_to: today })
      : skip(),
    want.has("deliveries") && kind !== "bar"
      ? supabase
          .from("fs_deliveries")
          .select("id, supplier_name, outcome, recorded_at")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .gte("recorded_at", dayStart)
          .lt("recorded_at", dayEnd)
          .order("recorded_at", { ascending: false })
          .order("id")
          .limit(50)
      : skip<{ id: string; supplier_name: string; outcome: string; recorded_at: string }[]>(),
    want.has("deliveries") && kind === "bar"
      ? supabase
          .from("st_movements")
          .select("id, quantity_change, occurred_at, item:st_items(name, unit)")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .eq("kind", "delivery")
          .gte("occurred_at", dayStart)
          .lt("occurred_at", dayEnd)
          .order("occurred_at", { ascending: false })
          .order("id")
          .limit(50)
      : skip(),
    want.has("issues")
      ? supabase
          .from("incident_reports")
          .select("id, title, severity, reported_at")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .neq("status", "resolved")
          .order("reported_at", { ascending: false })
          .order("id")
          .limit(50)
      : skip<{ id: string; title: string; severity: string; reported_at: string }[]>(),
    want.has("team")
      ? supabase
          .from("shifts")
          .select("id, membership_id")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .eq("status", "published")
          .lt("starts_at", dayEnd)
          .gt("ends_at", dayStart)
          .limit(1000)
      : skip<{ id: string; membership_id: string | null }[]>(),
    want.has("covers")
      ? loadDailyCovers(supabase, ws, loc, today, today)
      : skip<{ covers: number | null }[]>(),
    want.has("events")
      ? supabase
          .from("ev_events")
          .select("id, title, starts_at, guests")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .in("status", ["provisional", "confirmed"])
          .gte("starts_at", dayStart)
          .lt("starts_at", dayEnd)
          .order("starts_at")
          .order("id")
          .limit(20)
      : skip<{ id: string; title: string; starts_at: string; guests: number }[]>(),
    want.has("stock")
      ? supabase
          .from("st_items")
          .select("id, name, on_hand, reorder_level")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .is("archived_at", null)
          .order("name")
          .order("id")
          .limit(1000)
      : skip<StockRow[]>(),
    want.has("recipes")
      ? supabase
          .from("allergen_recipes")
          .select("id", { count: "exact", head: true })
          .eq("organisation_id", org)
          .eq("is_sub_recipe", false)
          .is("archived_at", null)
      : Promise.resolve({ data: null, count: null }),
    want.has("recipes")
      ? supabase
          .from("allergen_recipes")
          .select("id", { count: "exact", head: true })
          .eq("organisation_id", org)
          .eq("is_sub_recipe", false)
          .is("archived_at", null)
          .not("approved_version_id", "is", null)
      : Promise.resolve({ data: null, count: null }),
    want.has("prep") ? loadPrepToday(supabase, org, loc, today) : skip<{ status: string }[]>(),
    want.has("eightySix")
      ? (() => {
          const q = supabase
            .from("fnb_eighty_six")
            .select("id, name, area, marked_at")
            .eq("organisation_id", org)
            .eq("location_id", loc)
            .is("back_at", null)
            .gt("expires_at", new Date().toISOString());
          return (kind === "restaurant" ? q : q.eq("area", kind))
            .order("marked_at", { ascending: false })
            .order("id")
            .limit(50);
        })()
      : skip<{ id: string; name: string; area: string; marked_at: string }[]>(),
    want.has("refusals")
      ? supabase
          .from("fnb_refusals")
          .select("id", { count: "exact", head: true })
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .gte("occurred_at", dayStart)
          .lt("occurred_at", dayEnd)
      : Promise.resolve({ data: null, count: null }),
    temps
      ? supabase.rpc("fs_equipment_departments", { p_organisation_id: org })
      : skip<EquipmentHome[]>(),
  ]);

  const all: Result<unknown>[] = [
    checks,
    equipment,
    logs,
    cleaning,
    fsDeliveries,
    stDeliveries,
    issues,
    shifts,
    forecast,
    events,
    stock,
    dishes,
    approved,
    prepTasks,
    eightySix,
    refusals,
    homes,
  ];
  const failed = log.failed || all.some((r) => !!r.error);

  type CheckRow = {
    template_id: string;
    template_name: string;
    location_id: string;
    run_status: string | null;
    is_overdue: boolean;
  };
  const checkRows = ((checks.data as CheckRow[] | null) ?? []).filter((c) => c.location_id === loc);
  type CleanRow = { location_id: string; period_end: string; status: string };
  const cleanRows = ((cleaning.data as CleanRow[] | null) ?? []).filter(
    (c) => c.location_id === loc && c.period_end >= today,
  );
  type StDelivery = {
    id: string;
    quantity_change: number;
    occurred_at: string;
    item: { name: string; unit: string } | null;
  };

  const deliveries = !want.has("deliveries")
    ? null
    : kind === "bar"
      ? ((stDeliveries.data as StDelivery[] | null) ?? []).map((d) => ({
          id: d.id,
          label: `${d.item?.name ?? "—"} × ${d.quantity_change}${d.item?.unit ? ` ${d.item.unit}` : ""}`,
          at: d.occurred_at,
          problem: false,
        }))
      : (fsDeliveries.data ?? []).map((d) => ({
          id: d.id,
          label: d.supplier_name,
          at: d.recorded_at,
          problem: d.outcome !== "accepted",
        }));

  const checked = withoutElsewhere(
    equipment.data ?? [],
    logs.data ?? [],
    homes.data ?? [],
    (h) => h.department_kind !== "kitchen",
  );

  return {
    plan,
    failed,
    checks: want.has("checks")
      ? {
          summary: checklistSummary(checkRows),
          rows: checkRows.map((c) => ({
            id: c.template_id,
            name: c.template_name,
            done: c.run_status === "completed",
            overdue: c.is_overdue,
          })),
        }
      : null,
    temperatures: temps
      ? temperatureSummary(
          checked.equipment.map((e) => e.id),
          checked.logs,
        )
      : null,
    temperaturesElsewhere: checked.left,
    cleaning: want.has("cleaning") ? cleaningSummary(cleanRows) : null,
    deliveries,
    issues: want.has("issues") ? (issues.data ?? []) : null,
    team: want.has("team")
      ? {
          shifts: (shifts.data ?? []).length,
          people: new Set((shifts.data ?? []).map((s) => s.membership_id).filter(Boolean)).size,
          open: (shifts.data ?? []).filter((s) => !s.membership_id).length,
        }
      : null,
    covers: want.has("covers") ? (forecast.data?.[0]?.covers ?? null) : undefined,
    events: want.has("events") ? (events.data ?? []) : null,
    stock: want.has("stock") ? lowStock(stock.data ?? []) : null,
    recipes:
      want.has("recipes") && dishes.count !== null && approved.count !== null
        ? { approved: approved.count, total: dishes.count }
        : null,
    prep: want.has("prep") && prepTasks.data ? prepProgress(prepTasks.data) : null,
    eightySix: want.has("eightySix") ? (eightySix.data ?? []) : null,
    refusals: want.has("refusals") ? (refusals.count ?? null) : null,
    refusalsOwn: !log.covered,
  };
}

/** Today's prep tasks at a property (every service), or null data when no list was built. */
async function loadPrepToday(
  supabase: Awaited<ReturnType<typeof createClient>>,
  org: string,
  loc: string,
  today: string,
): Promise<Result<{ status: string }[]>> {
  const lists = await supabase
    .from("fnb_prep_lists")
    .select("id")
    .eq("organisation_id", org)
    .eq("location_id", loc)
    .eq("service_date", today)
    .limit(10);
  if (lists.error) return { data: null, error: lists.error };
  const ids = (lists.data ?? []).map((l) => l.id);
  if (!ids.length) return { data: null };
  return supabase
    .from("fnb_prep_tasks")
    .select("status")
    .eq("organisation_id", org)
    .in("list_id", ids)
    .limit(1000);
}
