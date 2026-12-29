import "server-only";
import type { Supabase } from "@/core/server-action";
import { addDays } from "@/core/time";
import type { Nation } from "./nation";
import type {
  CcpLinkType,
  HaccpDraft,
  HaccpGuide,
  HaccpStep,
  HazardType,
  LimitUnit,
} from "./template";
import { loaded } from "@/lib/supabase/loaded";

export type HaccpVersionRow = {
  id: string;
  plan_id: string;
  location_id: string;
  version_no: number;
  status: "draft" | "published" | "superseded";
  guide: HaccpGuide;
  review_due_on: string | null;
  published_by: string | null;
  published_at: string | null;
  created_at: string;
  /** When a draft was last saved: a save from a page that showed an older one is refused. */
  saved_at: string;
};

const VERSION_COLUMNS =
  "id, plan_id, location_id, version_no, status, guide, review_due_on, published_by, published_at, created_at, saved_at";

/** Every plan the caller can see (RLS: Food safety staff at their properties), with its versions. */
export async function loadPlansOverview(supabase: Supabase, orgId: string) {
  const [plans, versions] = await Promise.all([
    supabase.from("fs_haccp_plans").select("id, location_id, nation").eq("organisation_id", orgId),
    supabase
      .from("fs_haccp_versions")
      .select(VERSION_COLUMNS)
      .eq("organisation_id", orgId)
      .order("version_no", { ascending: false })
      .limit(1000),
  ]);
  const byPlan = new Map<string, HaccpVersionRow[]>();
  for (const v of (versions.data ?? []) as HaccpVersionRow[]) {
    byPlan.set(v.plan_id, [...(byPlan.get(v.plan_id) ?? []), v]);
  }
  return {
    plans: (plans.data ?? []).map((p) => {
      const list = byPlan.get(p.id) ?? [];
      return {
        id: p.id,
        locationId: p.location_id,
        nation: p.nation as Nation,
        published: list.find((v) => v.status === "published") ?? null,
        draft: list.find((v) => v.status === "draft") ?? null,
      };
    }),
    error: plans.error ?? versions.error,
  };
}

/** One plan: its property, every version (newest first) and the recorded changes. */
export async function loadPlan(supabase: Supabase, orgId: string, planId: string) {
  const [plan, versions, changes] = await Promise.all([
    supabase
      .from("fs_haccp_plans")
      .select("id, location_id, nation")
      .eq("organisation_id", orgId)
      .eq("id", planId)
      .maybeSingle(),
    supabase
      .from("fs_haccp_versions")
      .select(VERSION_COLUMNS)
      .eq("organisation_id", orgId)
      .eq("plan_id", planId)
      .order("version_no", { ascending: false }),
    supabase
      .from("fs_haccp_changes")
      .select("id, change_kind, note, recorded_by, recorded_at")
      .eq("organisation_id", orgId)
      .eq("plan_id", planId)
      .order("recorded_at", { ascending: false })
      .limit(50),
  ]);
  const location = plan.data
    ? await loaded(
        supabase
          .from("locations")
          .select("name")
          .eq("organisation_id", orgId)
          .eq("id", plan.data.location_id)
          .maybeSingle(),
      )
    : null;
  return {
    plan: plan.data
      ? {
          id: plan.data.id,
          locationId: plan.data.location_id,
          nation: plan.data.nation as Nation,
          propertyName: location?.data?.name ?? "",
        }
      : null,
    versions: (versions.data ?? []) as HaccpVersionRow[],
    changes: changes.data ?? [],
    error: plan.error ?? versions.error ?? changes.error,
  };
}

export type VersionContent = {
  draft: HaccpDraft;
  /** Database ids of each step's CCP, in step order (null for a step without one). */
  ccpIds: (string | null)[];
};

/** A version's content as a draft (the shape the builder edits and the RPCs take). */
export async function loadVersionContent(
  supabase: Supabase,
  orgId: string,
  versionId: string,
): Promise<{ content: VersionContent | null; error: unknown }> {
  const [version, steps, hazards, ccps, links] = await Promise.all([
    supabase
      .from("fs_haccp_versions")
      .select("scope, guide, prerequisites")
      .eq("organisation_id", orgId)
      .eq("id", versionId)
      .maybeSingle(),
    supabase
      .from("fs_haccp_steps")
      .select("id, position, name, description")
      .eq("organisation_id", orgId)
      .eq("version_id", versionId)
      .order("position"),
    supabase
      .from("fs_haccp_hazards")
      .select("id, step_id, position, hazard_type, description, control_measure")
      .eq("organisation_id", orgId)
      .eq("version_id", versionId)
      .order("position"),
    supabase
      .from("fs_haccp_ccps")
      .select(
        "id, step_id, critical_limit, limit_value, limit_unit, monitoring, frequency, responsible, corrective_action, verification",
      )
      .eq("organisation_id", orgId)
      .eq("version_id", versionId),
    supabase
      .from("fs_haccp_ccp_links")
      .select("id, ccp_id, link_type, equipment_id, cleaning_task_id")
      .eq("organisation_id", orgId)
      .eq("version_id", versionId)
      .order("id"),
  ]);
  const error = version.error ?? steps.error ?? hazards.error ?? ccps.error ?? links.error;
  if (!version.data) return { content: null, error };
  const prereq = (version.data.prerequisites ?? {}) as Partial<HaccpDraft["prerequisites"]>;
  const ccpByStep = new Map((ccps.data ?? []).map((c) => [c.step_id, c]));
  const ccpIds: (string | null)[] = [];
  const draftSteps: HaccpStep[] = (steps.data ?? []).map((s) => {
    const c = ccpByStep.get(s.id);
    ccpIds.push(c?.id ?? null);
    return {
      name: s.name,
      description: s.description,
      hazards: (hazards.data ?? [])
        .filter((h) => h.step_id === s.id)
        .map((h) => ({
          type: h.hazard_type as HazardType,
          description: h.description,
          control: h.control_measure,
        })),
      ccp: c
        ? {
            critical_limit: c.critical_limit,
            limit_value: c.limit_value === null ? null : Number(c.limit_value),
            limit_unit: c.limit_unit as LimitUnit | null,
            monitoring: c.monitoring,
            frequency: c.frequency,
            responsible: c.responsible,
            corrective_action: c.corrective_action,
            verification: c.verification,
            links: (links.data ?? [])
              .filter((l) => l.ccp_id === c.id)
              .map((l) => ({
                type: l.link_type as CcpLinkType,
                id: l.equipment_id ?? l.cleaning_task_id ?? null,
              })),
          }
        : null,
    };
  });
  return {
    content: {
      draft: {
        scope: version.data.scope,
        guide: version.data.guide as HaccpGuide,
        prerequisites: {
          cleaning: prereq.cleaning === true,
          training: prereq.training === true,
          pest_control: typeof prereq.pest_control === "string" ? prereq.pest_control : "",
          equipment: prereq.equipment === true,
        },
        steps: draftSteps,
      },
      ccpIds,
    },
    error,
  };
}

export type CcpMonitoring = {
  expected: number;
  recorded: number;
  outOfRange: number;
  missedCleaning: number;
  rejectedDeliveries: number;
  /** Missing records plus out-of-range readings, missed cleaning and rejected deliveries. */
  problems: number;
};

/** Monitoring for each CCP of a version over the last `days` days (to today). */
export async function loadMonitoring(
  supabase: Supabase,
  orgId: string,
  versionId: string,
  today: string,
  days: number,
) {
  const { data, error } = await supabase.rpc("fs_haccp_ccp_monitoring", {
    p_org: orgId,
    p_version: versionId,
    p_from: addDays(today, -(days - 1)),
    p_to: today,
  });
  const byCcp = new Map<string, CcpMonitoring>();
  for (const r of data ?? []) {
    byCcp.set(r.ccp_id, {
      expected: r.expected,
      recorded: r.recorded,
      outOfRange: r.out_of_range,
      missedCleaning: r.missed_cleaning,
      rejectedDeliveries: r.rejected_deliveries,
      problems:
        Math.max(r.expected - r.recorded, 0) +
        r.out_of_range +
        r.missed_cleaning +
        r.rejected_deliveries,
    });
  }
  return { byCcp, error };
}

/** Equipment and cleaning tasks at a property, for CCP record links. */
export async function loadLinkTargets(supabase: Supabase, orgId: string, locationId: string) {
  const [equipment, tasks] = await Promise.all([
    loaded(
      supabase
        .from("fs_equipment")
        .select("id, name")
        .eq("organisation_id", orgId)
        .eq("location_id", locationId)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      supabase
        .from("fs_cleaning_tasks")
        .select("id, title")
        .eq("organisation_id", orgId)
        .eq("location_id", locationId)
        .is("archived_at", null)
        .order("title"),
    ),
  ]);
  return {
    equipment: (equipment.data ?? []).map((e) => ({ id: e.id, name: e.name })),
    cleaningTasks: (tasks.data ?? []).map((c) => ({ id: c.id, name: c.title })),
  };
}

/** Names of the equipment and cleaning tasks a version's CCPs link to (archived ones too). */
export async function loadLinkNames(supabase: Supabase, orgId: string, draft: HaccpDraft) {
  const ids = (type: CcpLinkType) => [
    ...new Set(
      draft.steps.flatMap((s) =>
        (s.ccp?.links ?? []).filter((l) => l.type === type && l.id).map((l) => l.id as string),
      ),
    ),
  ];
  const [equipment, tasks] = [ids("equipment"), ids("cleaning_task")];
  const [e, c] = await Promise.all([
    loaded(
      equipment.length
        ? supabase
            .from("fs_equipment")
            .select("id, name")
            .eq("organisation_id", orgId)
            .in("id", equipment)
        : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    ),
    loaded(
      tasks.length
        ? supabase
            .from("fs_cleaning_tasks")
            .select("id, title")
            .eq("organisation_id", orgId)
            .in("id", tasks)
        : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    ),
  ]);
  return new Map<string, string>([
    ...(e.data ?? []).map((x) => [x.id, x.name] as [string, string]),
    ...(c.data ?? []).map((x) => [x.id, x.title] as [string, string]),
  ]);
}
