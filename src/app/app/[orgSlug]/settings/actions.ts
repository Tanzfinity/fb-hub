"use server";
import { logger } from "@/lib/log";
import { siteOrigin } from "@/lib/site-origin";
import { defaultColourForKind, isDepartmentColour } from "@/core/department-colours";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { slugify } from "@/lib/utils";
import type { ActionResult } from "@/core/action-result";
import { ForbiddenError, isPermissionKey, type PermissionKey } from "@/core/permissions";
import { colourForm } from "@/core/business-colours/choice";
import { copiedPermissions } from "@/core/role-access";
import { MODULE_KEYS, type ModuleKey } from "@/core/modules";
import { departmentModulesToSave } from "@/core/department-modules";
import { listMyProperties } from "@/core/properties";
import { isWidgetKey, LISTED_WIDGETS, mergeWidgetSelection } from "@/core/widgets";
import {
  getAssignableRoles,
  getWorkspace,
  requirePermission,
  type Workspace,
} from "@/core/tenancy";
import {
  PEOPLE_IMPORT_MAX_ROWS,
  parsePeopleRows,
  type PeopleImportContext,
} from "@/core/people-import";
import { invitablePlaces } from "@/core/department-access";
import { readSpreadsheet, SpreadsheetError } from "@/lib/spreadsheet";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { LEAVING_REASONS } from "@/core/leaving";
import { removeHeaderPhotos } from "@/core/header-photos";
import { positionChanges } from "./people/positions";
import { workplaceChanges } from "./people/workplaces";
import {
  departmentSchema,
  inviteSchema,
  jobPositionSchema,
  locationSchema,
  organisationProfileSchema,
  outletSchema,
  roleSchema,
  uuidSchema,
} from "@/core/schemas";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Translate = Awaited<ReturnType<typeof getTranslations<"settings">>>;
type Ctx = { ws: Workspace; supabase: Supabase; t: Translate; base: string };

const str = (fd: FormData, key: string) => {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
};

/**
 * Wraps every settings action: resolves the workspace from the URL slug,
 * checks permissions server-side, converts errors to friendly messages and
 * refreshes the organisation's pages. RLS enforces the same rules again.
 */
async function run(
  formData: FormData,
  permissions: PermissionKey[],
  fn: (ctx: Ctx) => Promise<ActionResult | void>,
): Promise<ActionResult> {
  const t = await getTranslations("settings");
  const slug = str(formData, "orgSlug");
  try {
    const ws = await getWorkspace(slug);
    permissions.forEach((p) => requirePermission(ws, p));
    const supabase = await createClient();
    const base = `/app/${ws.organisation.slug}`;
    const result = await fn({ ws, supabase, t, base });
    revalidatePath(base, "layout");
    return { status: "success", message: t("saved"), ...result, at: Date.now() };
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { status: "error", message: t("errors.forbidden"), at: Date.now() };
    }
    if (error instanceof ActionError) {
      return { status: "error", message: error.message, at: Date.now() };
    }
    // Let Next.js handle redirects and notFound().
    if (isNextControlFlow(error)) throw error;
    logger.error("action.failed", { kind: "action", action: "settings", error });
    return { status: "error", message: t("errors.generic"), at: Date.now() };
  }
}

class ActionError extends Error {}

function isNextControlFlow(error: unknown) {
  const digest = (error as { digest?: unknown })?.digest;
  return typeof digest === "string" && (digest.startsWith("NEXT_") || digest.includes("REDIRECT"));
}

/** Turns a database error into a user-facing message. */
function dbError(t: Translate, error: PostgrestError): never {
  // P0001: messages written by our own triggers/functions in plain British English.
  if (error.code === "P0001") throw new ActionError(error.message);
  if (error.code === "23505") throw new ActionError(t("errors.duplicate"));
  if (error.code === "42501") throw new ActionError(t("errors.forbidden"));
  if (error.code === "23514") throw new ActionError(t("errors.invalid"));
  logger.error("action.db_error", { kind: "action", action: "settings", code: error.code });
  throw new ActionError(t("errors.generic"));
}

/** Invitations have their own limits: the person's properties and departments, and one open link per email. */
function inviteError(t: Translate, error: PostgrestError): never {
  if (error.code === "42501") throw new ActionError(t("people.inviteOutside"));
  // The import names the address; the property is never named.
  if (error.hint === "invitation_open_elsewhere" && error.details)
    throw new ActionError(t("people.import.openElsewhere", { email: error.details }));
  if (error.code === "23505") throw new ActionError(t("people.inviteElsewhere"));
  dbError(t, error);
}

function invalid(t: Translate, issueKey?: string): never {
  throw new ActionError(issueKey ? t(`validation.${issueKey}` as never) : t("errors.invalid"));
}

// ---------------------------------------------------------------------------
// Organisation profile and dashboard
// ---------------------------------------------------------------------------

export async function updateOrganisation(_: ActionResult, fd: FormData) {
  return run(fd, ["org.manage"], async ({ ws, supabase, t }) => {
    const parsed = organisationProfileSchema.safeParse({
      name: fd.get("name"),
      businessTypes: fd.getAll("businessTypes"),
    });
    if (!parsed.success) invalid(t, parsed.error.issues[0]?.message);
    const { error } = await supabase
      .from("organisations")
      .update({ name: parsed.data.name, business_types: parsed.data.businessTypes })
      .eq("id", ws.organisation.id);
    if (error) dbError(t, error);
  });
}

/** Settings, Colours: a palette, the business's own colours, or back to Sunrise (nothing stored). */
export async function updateBusinessColours(_: ActionResult, fd: FormData) {
  return run(fd, ["org.manage"], async ({ ws, supabase, t }) => {
    // Only a business's own demo has colours of its own; the examples stay as they are. The database refuses it as well.
    if (ws.organisation.is_demo && ws.demoKind !== "own")
      throw new ActionError(t("colours.demoRefused"));
    const parsed = colourForm.safeParse({
      choice: str(fd, "choice"),
      main: str(fd, "main"),
      support: str(fd, "support"),
      page: str(fd, "page"),
    });
    if (!parsed.success) throw new ActionError(t("colours.invalid"));
    const { error } = await supabase
      .from("organisations")
      .update({ app_colours: parsed.data })
      .eq("id", ws.organisation.id);
    if (error) dbError(t, error);
    return { message: t(parsed.data ? "colours.saved" : "colours.savedSunrise") };
  });
}

export async function updateDashboardWidgets(_: ActionResult, fd: FormData) {
  return run(fd, ["org.manage"], async ({ ws, supabase, t }) => {
    const selected = new Set(
      fd.getAll("widgets").filter((w): w is string => typeof w === "string"),
    );
    if ([...selected].some((w) => !isWidgetKey(w))) invalid(t);
    // Listed cards follow the form; other saved keys are kept. Catalogue order, Action Centre first.
    const widgets = mergeWidgetSelection(
      ws.organisation.dashboard_widgets,
      [...selected],
      LISTED_WIDGETS,
    );
    const { error } = await supabase
      .from("organisations")
      .update({ dashboard_widgets: widgets })
      .eq("id", ws.organisation.id);
    if (error) dbError(t, error);
  });
}

// ---------------------------------------------------------------------------
// Locations, departments, outlets
// ---------------------------------------------------------------------------

function parseLocation(fd: FormData, t: Translate) {
  const parsed = locationSchema.safeParse({
    name: fd.get("name"),
    addressLine1: fd.get("addressLine1") ?? "",
    addressLine2: fd.get("addressLine2") ?? "",
    town: fd.get("town") ?? "",
    postcode: (str(fd, "postcode") || "").toUpperCase(),
    phone: fd.get("phone") ?? "",
    nation: str(fd, "nation") || null,
  });
  if (!parsed.success) invalid(t, parsed.error.issues[0]?.message);
  const d = parsed.data;
  return {
    name: d.name,
    address_line1: d.addressLine1 ?? null,
    address_line2: d.addressLine2 ?? null,
    town: d.town ?? null,
    postcode: d.postcode ?? null,
    phone: d.phone ?? null,
    nation: d.nation ?? null,
  };
}

export async function createLocation(_: ActionResult, fd: FormData) {
  return run(fd, ["locations.manage"], async ({ ws, supabase, t }) => {
    const values = parseLocation(fd, t);
    const { error } = await supabase
      .from("locations")
      .insert({ ...values, organisation_id: ws.organisation.id });
    if (error) dbError(t, error);
    return { message: t("locations.created") };
  });
}

export async function updateLocation(_: ActionResult, fd: FormData) {
  return run(fd, ["locations.manage"], async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("locationId"));
    if (!id.success) invalid(t);
    const values = parseLocation(fd, t);
    const { error } = await supabase
      .from("locations")
      .update(values)
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id);
    if (error) dbError(t, error);
  });
}

async function setArchived(
  table: "locations" | "departments" | "outlets",
  fd: FormData,
  ctx: Ctx,
  idField: string,
) {
  const id = uuidSchema.safeParse(fd.get(idField));
  if (!id.success) invalid(ctx.t);
  const archive = str(fd, "archive") !== "false";
  const { error } = await ctx.supabase
    .from(table)
    .update({ archived_at: archive ? new Date().toISOString() : null })
    .eq("id", id.data)
    .eq("organisation_id", ctx.ws.organisation.id);
  if (error) dbError(ctx.t, error);
  return { message: archive ? ctx.t("archived") : ctx.t("restored") };
}

export async function archiveLocation(_: ActionResult, fd: FormData) {
  return run(fd, ["locations.manage"], (ctx) => setArchived("locations", fd, ctx, "locationId"));
}

export async function createDepartment(_: ActionResult, fd: FormData) {
  return run(fd, ["locations.manage"], async ({ ws, supabase, t }) => {
    const locationId = uuidSchema.safeParse(fd.get("locationId"));
    const parsed = departmentSchema.safeParse({ name: fd.get("name"), kind: fd.get("kind") });
    if (!locationId.success) invalid(t);
    if (!parsed.success) invalid(t, parsed.error.issues[0]?.message);
    const colour = fd.get("colour");
    const { error } = await supabase.from("departments").insert({
      organisation_id: ws.organisation.id,
      location_id: locationId.data,
      name: parsed.data.name,
      kind: parsed.data.kind,
      colour: isDepartmentColour(colour) ? colour : defaultColourForKind(parsed.data.kind),
    });
    if (error) dbError(t, error);
  });
}

/** Changes the colour a department shows in on the rota. */
export async function setDepartmentColour(_: ActionResult, fd: FormData) {
  return run(fd, ["locations.manage"], async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("departmentId"));
    const colour = fd.get("colour");
    if (!id.success || !isDepartmentColour(colour)) invalid(t);
    const { error } = await supabase
      .from("departments")
      .update({ colour: colour as string })
      .eq("id", id.data!)
      .eq("organisation_id", ws.organisation.id);
    if (error) dbError(t, error);
  });
}

export async function archiveDepartment(_: ActionResult, fd: FormData) {
  return run(fd, ["locations.manage"], (ctx) =>
    setArchived("departments", fd, ctx, "departmentId"),
  );
}

export async function createOutlet(_: ActionResult, fd: FormData) {
  return run(fd, ["locations.manage"], async ({ ws, supabase, t }) => {
    const locationId = uuidSchema.safeParse(fd.get("locationId"));
    const parsed = outletSchema.safeParse({ name: fd.get("name") });
    if (!locationId.success) invalid(t);
    if (!parsed.success) invalid(t, parsed.error.issues[0]?.message);
    const { error } = await supabase.from("outlets").insert({
      organisation_id: ws.organisation.id,
      location_id: locationId.data,
      name: parsed.data.name,
    });
    if (error) dbError(t, error);
  });
}

export async function archiveOutlet(_: ActionResult, fd: FormData) {
  return run(fd, ["locations.manage"], (ctx) => setArchived("outlets", fd, ctx, "outletId"));
}

// ---------------------------------------------------------------------------
// People and invitations
// ---------------------------------------------------------------------------

const inviteDepartmentsSchema = z
  .object({ ids: z.array(uuidSchema).max(50), primary: z.union([uuidSchema, z.literal("")]) })
  .refine((v) => v.primary === "" || v.ids.includes(v.primary))
  .transform((v) => {
    const ids = [...new Set(v.ids)];
    return v.primary ? [v.primary, ...ids.filter((d) => d !== v.primary)] : ids;
  });

export async function inviteMember(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ ws, supabase, t }) => {
    const parsed = inviteSchema.safeParse({
      email: fd.get("email"),
      roleId: fd.get("roleId"),
      locationId: fd.get("locationId") ?? "",
    });
    if (!parsed.success) invalid(t, parsed.error.issues[0]?.message);
    const { email, roleId, locationId } = parsed.data;
    // Departments at that property (the database checks they are there and within reach);
    // the main one goes first.
    const departments = inviteDepartmentsSchema.safeParse({
      ids: fd.getAll("departmentIds").map(String),
      primary: str(fd, "primaryDepartmentId"),
    });
    if (!departments.success || (departments.data.length > 0 && !locationId)) invalid(t);

    // Already a member? (someone deleted can be invited back)
    const { data: taken, error: takenError } = await supabase.rpc("staff_email_taken", {
      p_org: ws.organisation.id,
      p_emails: [email],
    });
    if (takenError) dbError(t, takenError);
    if (taken?.length) throw new ActionError(t("people.alreadyMember"));

    // A new link replaces any open invitation for the same email. Both steps run
    // in one transaction, so a failed insert leaves the old link working.
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
    const { error } = await supabase.rpc("create_invitation", {
      p_org: ws.organisation.id,
      p_email: email,
      p_role: roleId,
      p_location: locationId ?? null,
      p_token_hash: tokenHash,
      p_departments: departments.data.length > 0 ? departments.data : null,
    });
    if (error) inviteError(t, error);

    return {
      message: t("people.invited", { email }),
      link: `${await siteOrigin()}/invite/${token}`,
    };
  });
}

const otherPropertySchema = z.object({
  membershipId: uuidSchema,
  locationId: uuidSchema,
  whole: z.boolean(),
  departments: z.array(uuidSchema).max(50),
  primary: z.union([z.literal(""), uuidSchema]),
});

/**
 * Gives somebody who works at another property a second workplace here. The database decides who can
 * be added and where, marks the place as added from elsewhere and tells the people concerned; the
 * manager gets no authority over the person (migration 20270107100000).
 */
export async function addFromOtherProperty(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ supabase, t }) => {
    if (!str(fd, "membershipId")) throw new ActionError(t("people.otherProperty.choosePerson"));
    const parsed = otherPropertySchema.safeParse({
      membershipId: fd.get("membershipId"),
      locationId: fd.get("locationId"),
      whole: str(fd, "whole") === "1",
      departments: [...new Set(fd.getAll("departmentIds").map(String))],
      primary: str(fd, "primaryDepartmentId"),
    });
    if (!parsed.success) invalid(t);
    const { membershipId, locationId, whole, departments, primary } = parsed.data;
    if (!whole && departments.length === 0)
      throw new ActionError(t("people.otherProperty.choosePlace"));
    const { error } = await supabase.rpc("set_member_departments", {
      p_membership: membershipId,
      p_location: locationId,
      p_departments: whole ? [] : departments,
      p_primary: whole ? null : primary || null,
    });
    if (error?.code === "42501") throw new ActionError(t("people.otherProperty.refused"));
    if (error) dbError(t, error);
    return { message: t("people.otherProperty.added") };
  });
}

export async function revokeInvitation(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("invitationId"));
    if (!id.success) invalid(t);
    const { data, error } = await supabase
      .from("invitations")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) dbError(t, error);
    if (!data || data.length === 0) throw new ActionError(t("people.revokeNothing"));
    return { message: t("people.revoked") };
  });
}

export async function updateMemberRole(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ ws, supabase, t }) => {
    const membershipId = uuidSchema.safeParse(fd.get("membershipId"));
    const roleId = uuidSchema.safeParse(fd.get("roleId"));
    if (!membershipId.success || !roleId.success) invalid(t);
    if (membershipId.data === ws.membershipId) throw new ActionError(t("people.notYourself"));
    const { data, error } = await supabase
      .from("memberships")
      .update({ role_id: roleId.data })
      .eq("id", membershipId.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) dbError(t, error);
    if (!data || data.length === 0) throw new ActionError(t("errors.forbidden"));
  });
}

export async function setMemberStatus(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ ws, supabase, t }) => {
    const membershipId = uuidSchema.safeParse(fd.get("membershipId"));
    const status = str(fd, "status");
    if (!membershipId.success || (status !== "active" && status !== "suspended")) invalid(t);
    if (membershipId.data === ws.membershipId) throw new ActionError(t("people.notYourself"));
    const { data, error } = await supabase
      .from("memberships")
      .update({ status })
      .eq("id", membershipId.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) dbError(t, error);
    if (!data || data.length === 0) throw new ActionError(t("errors.forbidden"));
    return { message: status === "suspended" ? t("people.suspended") : t("people.reactivated") };
  });
}

/**
 * Delete a person from the business. Their access ends at once; their records
 * stay linked and a copy of their details is kept on the Deleted people page
 * for 10 years (public.delete_member checks permission again).
 */
export async function deleteMember(_: ActionResult, fd: FormData) {
  let redirectTo: string | null = null;
  const result = await run(fd, ["people.manage"], async ({ ws, supabase, t, base }) => {
    const membershipId = uuidSchema.safeParse(fd.get("membershipId"));
    const reason = z.string().trim().max(500).safeParse(str(fd, "reason"));
    if (!membershipId.success || !reason.success) invalid(t);
    if (str(fd, "confirm") !== "yes") throw new ActionError(t("people.deleteConfirmRequired"));
    if (membershipId.data === ws.membershipId) throw new ActionError(t("people.notYourself"));
    const { data: member } = await loaded(
      supabase
        .from("memberships")
        .select("user_id")
        .eq("id", membershipId.data)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    );
    const { error } = await supabase.rpc("delete_member", {
      p_membership: membershipId.data,
      p_reason: reason.data || undefined,
    });
    if (error?.code === "P0002") throw new ActionError(t("errors.forbidden"));
    if (error) dbError(t, error);
    // Their header choice went with the membership (database trigger); now their photos.
    if (member?.user_id) await removeHeaderPhotos(supabase, ws.organisation.id, member.user_id);
    redirectTo = `${base}/settings/people/deleted`;
  });
  if (redirectTo && result.status === "success") redirect(redirectTo);
  return result;
}

const isoDate = z.iso.date();
const leavingReason = z.enum(LEAVING_REASONS).or(z.literal(""));

/**
 * Start and end dates with the business. The end date is the person's last day:
 * access ends after it, or at once with "end access now". They are kept (listed
 * as having left) until a manager reactivates or deletes them. An end date needs a
 * reason from the list, which includes "Prefer not to record".
 */
export async function setMemberDates(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ ws, supabase, t }) => {
    const membershipId = uuidSchema.safeParse(fd.get("membershipId"));
    const startsOn = isoDate.or(z.literal("")).safeParse(str(fd, "startsOn"));
    const endsOn = isoDate.or(z.literal("")).safeParse(str(fd, "endsOn"));
    const reason = leavingReason.safeParse(str(fd, "reason"));
    if (!membershipId.success || !startsOn.success || !endsOn.success || !reason.success)
      invalid(t);
    if (membershipId.data === ws.membershipId) throw new ActionError(t("people.notYourself"));
    if (startsOn.data && endsOn.data && endsOn.data < startsOn.data) {
      throw new ActionError(t("people.datesOrder"));
    }
    const endNow = str(fd, "endNow") === "yes";
    if ((endsOn.data || endNow) && !reason.data) throw new ActionError(t("people.reasonNeeded"));
    const { data, error } = await supabase.rpc("set_member_dates", {
      p_membership: membershipId.data,
      p_starts_on: startsOn.data || null,
      p_ends_on: endsOn.data || null,
      p_end_now: endNow,
      p_reason: reason.data || null,
    });
    if (error?.code === "P0002") throw new ActionError(t("errors.forbidden"));
    if (error?.code === "22023") throw new ActionError(t("people.datesOrder"));
    if (error) dbError(t, error);
    return {
      message:
        data === "ended"
          ? t("people.datesEnded")
          : data === "leaving"
            ? t("people.datesLeaving")
            : t("people.datesSaved"),
    };
  });
}

/** Give someone who left (or was suspended) access again, optionally with a new start date. */
export async function reactivateMember(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ ws, supabase, t }) => {
    const membershipId = uuidSchema.safeParse(fd.get("membershipId"));
    const startsOn = isoDate.or(z.literal("")).safeParse(str(fd, "startsOn"));
    if (!membershipId.success || !startsOn.success) invalid(t);
    if (membershipId.data === ws.membershipId) throw new ActionError(t("people.notYourself"));
    const { error } = await supabase.rpc("reactivate_member", {
      p_membership: membershipId.data,
      p_starts_on: startsOn.data || undefined,
    });
    if (error?.code === "P0002") throw new ActionError(t("errors.forbidden"));
    if (error) dbError(t, error);
    return { message: t("people.reactivated") };
  });
}

/**
 * Where someone works: for each property, not there, the whole property, or one or more
 * departments (one of them the main one). Fields are read by workplaceChanges(); each
 * property that changes is saved with set_member_departments, which runs as the caller so
 * the assignment rules (can_change_assignment) apply to every row. Department-level access
 * follows every department someone works in (see can_access_department in SQL).
 */
export async function updateMemberLocations(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ ws, supabase, t }) => {
    const membershipId = uuidSchema.safeParse(fd.get("membershipId"));
    if (!membershipId.success) invalid(t);

    // Only properties and departments the manager can see are considered.
    const [{ data: visible }, { data: departments }, { data: current, error: readError }] =
      await Promise.all([
        loaded(supabase.from("locations").select("id").eq("organisation_id", ws.organisation.id)),
        loaded(
          supabase
            .from("departments")
            .select("id, location_id, archived_at")
            .eq("organisation_id", ws.organisation.id),
        ),
        supabase
          .from("employee_assignments")
          .select("location_id, department_id, is_main_department")
          .eq("organisation_id", ws.organisation.id)
          .eq("membership_id", membershipId.data),
      ]);
    if (readError) dbError(t, readError);
    const currentDepts = new Set((current ?? []).map((a) => a.department_id));
    // Active departments, plus an archived one the person is still in (kept as is).
    const deptLocation = new Map(
      (departments ?? [])
        .filter((d) => !d.archived_at || currentDepts.has(d.id))
        .map((d) => [d.id, d.location_id] as const),
    );
    // Only properties shown on the form are changed: an archived property has no
    // field, and its assignments stay for when it is restored.
    const changes = workplaceChanges(
      fd.entries(),
      new Set((visible ?? []).map((l) => l.id)),
      deptLocation,
      current ?? [],
    );
    if (!changes) invalid(t);
    for (const c of changes) {
      const { error } = await supabase.rpc("set_member_departments", {
        p_membership: membershipId.data,
        p_location: c.locationId,
        p_departments: c.departments,
        p_primary: c.primary,
      });
      if (error?.hint === "person_out_of_reach") throw new ActionError(t("people.outOfReach"));
      if (error) dbError(t, error);
    }
  });
}

/**
 * The job position someone holds at each property they work at (Waiter, Head Chef, ...).
 * Form fields are `position_<assignmentId>` = "" | <positionId>. Separate from their role,
 * which decides what they may do. Written only through assignment_set_job_position.
 */
export async function updateMemberPositions(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ ws, supabase, t }) => {
    const membershipId = uuidSchema.safeParse(fd.get("membershipId"));
    if (!membershipId.success) invalid(t);
    const [{ data: assignments, error: readError }, { data: positions, error: posError }] =
      await Promise.all([
        supabase
          .from("employee_assignments")
          .select("id, job_position_id")
          .eq("organisation_id", ws.organisation.id)
          .eq("membership_id", membershipId.data),
        supabase
          .from("job_positions")
          .select("id, archived_at")
          .eq("organisation_id", ws.organisation.id),
      ]);
    if (readError) dbError(t, readError);
    if (posError) dbError(t, posError);
    const changes = positionChanges(fd.entries(), assignments ?? [], positions ?? []);
    if (!changes) invalid(t);
    for (const c of changes) {
      const { error } = await supabase.rpc("assignment_set_job_position", {
        p_assignment: c.assignmentId,
        p_position: c.positionId,
      });
      if (error) dbError(t, error);
    }
  });
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

export async function createRole(_: ActionResult, fd: FormData) {
  let redirectTo: string | null = null;
  const result = await run(fd, ["roles.manage"], async ({ ws, supabase, t, base }) => {
    const parsed = roleSchema.safeParse({
      name: fd.get("name"),
      description: fd.get("description") ?? "",
    });
    if (!parsed.success) invalid(t, parsed.error.issues[0]?.message);

    const baseKey =
      slugify(parsed.data.name)
        .replace(/-/g, "_")
        .replace(/^[^a-z]+/, "") || "role";
    const key = `${baseKey.slice(0, 40)}_${randomBytes(2).toString("hex")}`;

    const { data: role, error } = await supabase
      .from("roles")
      .insert({
        organisation_id: ws.organisation.id,
        key,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
      })
      .select("id")
      .single();
    if (error) dbError(t, error);

    // Optionally start from an existing role's permissions (only those you hold).
    const copyFrom = uuidSchema.safeParse(fd.get("copyFromRoleId"));
    if (copyFrom.success) {
      const { data: source } = await loaded(
        supabase.from("role_permissions").select("permission_key").eq("role_id", copyFrom.data),
      );
      const keys = copiedPermissions(
        (source ?? []).map((r) => r.permission_key),
        ws.permissions,
      );
      if (keys.length > 0) {
        const { error: copyError } = await supabase.from("role_permissions").insert(
          keys.map((permission_key) => ({
            organisation_id: ws.organisation.id,
            role_id: role.id,
            permission_key,
          })),
        );
        if (copyError) dbError(t, copyError);
      }
    }
    redirectTo = `${base}/settings/roles/${role.id}?created=1`;
  });
  if (redirectTo && result.status === "success") redirect(redirectTo);
  return result;
}

/**
 * Name, description and permissions of any role, standard roles included (owner, 21/12/2026).
 * Written only through role_save: you need roles.manage and every permission the role holds; you
 * can only give permissions you hold; the owner role keeps every permission; nobody changes the
 * permissions of their own role. Permissions you do not hold are kept as they are.
 */
export async function updateRole(_: ActionResult, fd: FormData) {
  return run(fd, ["roles.manage"], async ({ ws, supabase, t }) => {
    const roleId = uuidSchema.safeParse(fd.get("roleId"));
    const parsed = roleSchema.safeParse({
      name: fd.get("name"),
      description: fd.get("description") ?? "",
    });
    if (!roleId.success) invalid(t);
    if (!parsed.success) invalid(t, parsed.error.issues[0]?.message);
    const permissions =
      str(fd, "permissionsShown") === "yes"
        ? [
            ...new Set(
              fd
                .getAll("permissions")
                .filter((k): k is PermissionKey => typeof k === "string" && isPermissionKey(k)),
            ),
          ]
        : undefined;
    const { data: role } = await loaded(
      supabase
        .from("roles")
        .select("id")
        .eq("id", roleId.data)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    );
    if (!role) throw new ActionError(t("errors.forbidden"));
    const { error } = await supabase.rpc("role_save", {
      p_role: role.id,
      p_name: parsed.data.name,
      p_description: parsed.data.description ?? "",
      p_permissions: permissions,
    });
    if (error) dbError(t, error);
  });
}

/** Archive or restore any role except the owner role (role_set_archived). */
export async function archiveRole(_: ActionResult, fd: FormData) {
  return run(fd, ["roles.manage"], async ({ ws, supabase, t }) => {
    const roleId = uuidSchema.safeParse(fd.get("roleId"));
    if (!roleId.success) invalid(t);
    const archive = str(fd, "archive") !== "false";
    const { data: role } = await loaded(
      supabase
        .from("roles")
        .select("id")
        .eq("id", roleId.data)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    );
    if (!role) throw new ActionError(t("errors.forbidden"));
    const { error } = await supabase.rpc("role_set_archived", {
      p_role: role.id,
      p_archived: archive,
    });
    if (error) dbError(t, error);
    return { message: archive ? t("archived") : t("restored") };
  });
}

/** Move everyone on one role to another role (role_reassign_members). */
export async function reassignRoleMembers(_: ActionResult, fd: FormData) {
  return run(fd, ["roles.manage", "people.manage"], async ({ ws, supabase, t }) => {
    const from = uuidSchema.safeParse(fd.get("roleId"));
    const to = uuidSchema.safeParse(fd.get("toRoleId"));
    if (!from.success || !to.success) invalid(t);
    const { data: roles } = await loaded(
      supabase
        .from("roles")
        .select("id")
        .eq("organisation_id", ws.organisation.id)
        .in("id", [from.data, to.data]),
    );
    if ((roles ?? []).length !== 2) throw new ActionError(t("errors.forbidden"));
    const { data: moved, error } = await supabase.rpc("role_reassign_members", {
      p_from: from.data,
      p_to: to.data,
    });
    if (error) dbError(t, error);
    return { message: t("roles.moved", { count: moved ?? 0 }) };
  });
}

/** Delete a role nothing has used; otherwise it must be archived (role_delete). */
export async function deleteRole(_: ActionResult, fd: FormData) {
  let redirectTo: string | null = null;
  const result = await run(fd, ["roles.manage"], async ({ ws, supabase, t, base }) => {
    const roleId = uuidSchema.safeParse(fd.get("roleId"));
    if (!roleId.success) invalid(t);
    const { data: role } = await loaded(
      supabase
        .from("roles")
        .select("id")
        .eq("id", roleId.data)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    );
    if (!role) throw new ActionError(t("errors.forbidden"));
    const { error } = await supabase.rpc("role_delete", { p_role: role.id });
    if (error) dbError(t, error);
    redirectTo = `${base}/settings/roles`;
  });
  if (redirectTo && result.status === "success") redirect(redirectTo);
  return result;
}

// ---------------------------------------------------------------------------
// Job positions (what someone does; separate from their role)
// ---------------------------------------------------------------------------

/** Validates a job position form (name and the kind of department it usually sits in). */
function positionFields(fd: FormData, t: Translate) {
  const parsed = jobPositionSchema.safeParse({
    name: fd.get("name"),
    departmentKind: str(fd, "departmentKind"),
  });
  if (!parsed.success) invalid(t, parsed.error.issues[0]?.message);
  return parsed.data;
}

export async function createJobPosition(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ ws, supabase, t }) => {
    const p = positionFields(fd, t);
    const { error } = await supabase.rpc("job_position_create", {
      p_org: ws.organisation.id,
      p_name: p.name,
      p_department_kind: p.departmentKind ?? undefined,
    });
    if (error) dbError(t, error);
    return { message: t("positions.added") };
  });
}

/** Rename a job position or change its department kind; its workspace layout key is kept. */
export async function updateJobPosition(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("positionId"));
    if (!id.success) invalid(t);
    const p = positionFields(fd, t);
    const { data: current } = await loaded(
      supabase
        .from("job_positions")
        .select("id, workspace_template_key")
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    );
    if (!current) throw new ActionError(t("errors.forbidden"));
    const { error } = await supabase.rpc("job_position_update", {
      p_id: current.id,
      p_name: p.name,
      p_department_kind: p.departmentKind ?? undefined,
      p_template_key: current.workspace_template_key ?? undefined,
    });
    if (error) dbError(t, error);
  });
}

export async function archiveJobPosition(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("positionId"));
    if (!id.success) invalid(t);
    const archive = str(fd, "archive") !== "false";
    const { data: current } = await loaded(
      supabase
        .from("job_positions")
        .select("id")
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    );
    if (!current) throw new ActionError(t("errors.forbidden"));
    const { error } = await supabase.rpc("job_position_set_archived", {
      p_id: current.id,
      p_archived: archive,
    });
    if (error) dbError(t, error);
    return { message: archive ? t("archived") : t("restored") };
  });
}

export async function deleteJobPosition(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("positionId"));
    if (!id.success) invalid(t);
    const { data: current } = await loaded(
      supabase
        .from("job_positions")
        .select("id")
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    );
    if (!current) throw new ActionError(t("errors.forbidden"));
    const { error } = await supabase.rpc("job_position_delete", { p_id: current.id });
    if (error) dbError(t, error);
    return { message: t("positions.deleted") };
  });
}

// ---------------------------------------------------------------------------
// Modules
// ---------------------------------------------------------------------------

export async function setModuleEnabled(_: ActionResult, fd: FormData) {
  return run(fd, ["modules.manage"], async ({ ws, supabase, t }) => {
    const moduleKey = str(fd, "moduleKey");
    if (!(MODULE_KEYS as readonly string[]).includes(moduleKey)) invalid(t);
    const enable = str(fd, "enable") === "true";
    // The database trigger is the real check; this gives the friendly message first.
    if (enable && !ws.grantedModules.has(moduleKey as ModuleKey)) {
      throw new ActionError(t("errors.notInPlan"));
    }

    const { data: row } = await loaded(
      supabase
        .from("organisation_modules")
        .select("module_key, disabled_at")
        .eq("organisation_id", ws.organisation.id)
        .eq("module_key", moduleKey)
        .maybeSingle(),
    );

    let error: PostgrestError | null = null;
    if (enable && !row) {
      ({ error } = await supabase
        .from("organisation_modules")
        .insert({ organisation_id: ws.organisation.id, module_key: moduleKey }));
    } else if (row) {
      ({ error } = await supabase
        .from("organisation_modules")
        .update({ disabled_at: enable ? null : new Date().toISOString() })
        .eq("organisation_id", ws.organisation.id)
        .eq("module_key", moduleKey));
    }
    if (error) dbError(t, error);
    return { message: enable ? t("modules.enabled") : t("modules.disabled") };
  });
}

// ---------------------------------------------------------------------------
// Module departments (which department-scoped modules each department uses)
// ---------------------------------------------------------------------------

const departmentModulesSchema = z.object({
  departmentId: uuidSchema,
  modules: z.array(z.string().max(40)).max(40),
  applySameName: z.boolean(),
});

export async function saveDepartmentModules(_: ActionResult, fd: FormData) {
  return run(fd, ["modules.manage"], async ({ ws, supabase, t }) => {
    const parsed = departmentModulesSchema.safeParse({
      departmentId: str(fd, "departmentId"),
      modules: fd.getAll("modules").filter((v): v is string => typeof v === "string"),
      applySameName: str(fd, "applySameName") === "true",
    });
    if (!parsed.success) invalid(t);
    const { departmentId, modules, applySameName } = parsed.data;

    const [
      { data: catalogue, error: catalogueError },
      { data: allDepartments, error: deptError },
      properties,
    ] = await Promise.all([
      supabase.from("modules").select("key, status, department_scoped"),
      supabase
        .from("departments")
        .select("id, name, location_id")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null),
      listMyProperties(ws),
    ]);
    if (catalogueError) dbError(t, catalogueError);
    if (deptError) dbError(t, deptError);
    // "The same name everywhere" means at the properties this person works at, as the database checks.
    const departments = (allDepartments ?? []).filter((d) =>
      properties.some((p) => p.id === d.location_id),
    );
    const offered = (catalogue ?? [])
      .filter(
        (m) =>
          m.status === "available" && m.department_scoped && ws.orgModules.has(m.key as ModuleKey),
      )
      .map((m) => m.key);
    const toSave = departmentModulesToSave(modules, offered);
    if (toSave === null) throw new ActionError(t("moduleDepartments.pickOne"));

    const department = departments.find((d) => d.id === departmentId);
    if (!department) invalid(t);
    const name = department.name.trim().toLowerCase();
    const targets = applySameName
      ? departments.filter((d) => d.name.trim().toLowerCase() === name).map((d) => d.id)
      : [departmentId];

    // One call: every department changes, or none does.
    const { error } = await supabase.rpc("set_departments_modules", {
      p_org: ws.organisation.id,
      p_departments: targets,
      p_modules: toSave,
    });
    if (error) dbError(t, error);
    return { message: t("moduleDepartments.saved", { count: targets.length }) };
  });
}

// ---------------------------------------------------------------------------
// Staff import from a spreadsheet
// ---------------------------------------------------------------------------

/** Reads the uploaded file and matches it against the business's roles, properties and team. */
async function readPeopleImport(fd: FormData, { ws, supabase, t }: Ctx) {
  const file = fd.get("file");
  if (!(file instanceof File)) invalid(t);
  let cells: string[][];
  try {
    cells = await readSpreadsheet(file, PEOPLE_IMPORT_MAX_ROWS);
  } catch (e) {
    const code = e instanceof SpreadsheetError ? e.code : "unreadable";
    throw new ActionError(t(`people.import.file.${code}`));
  }
  const orgId = ws.organisation.id;
  const [roles, locations, departments, positions, invitations] = await Promise.all([
    getAssignableRoles(ws),
    supabase
      .from("locations")
      .select("id, name")
      .eq("organisation_id", orgId)
      .is("archived_at", null)
      .order("name"),
    fetchAll((a, b) =>
      supabase
        .from("departments")
        .select("id, name, location_id")
        .eq("organisation_id", orgId)
        .is("archived_at", null)
        .order("id")
        .range(a, b),
    ),
    supabase
      .from("job_positions")
      .select("id, name")
      .eq("organisation_id", orgId)
      .is("archived_at", null),
    fetchAll((a, b) =>
      supabase
        .from("invitations")
        .select("id, email")
        .eq("organisation_id", orgId)
        .is("accepted_at", null)
        .is("revoked_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("id")
        .range(a, b),
    ),
  ]);
  for (const r of [locations, departments, positions, invitations]) {
    if (r.error) dbError(t, r.error);
  }
  // Only the places this person may invite into (the database holds the same rule).
  const places = invitablePlaces(
    ws,
    ws.assignedLocationIds,
    locations.data ?? [],
    departments.data ?? [],
  );
  const context: PeopleImportContext = {
    propertyRequired: !places.anywhere,
    roles: roles
      .filter((r) => !r.archived_at)
      .map((r) => ({ id: r.id, key: r.key, name: r.name, assignable: r.assignable })),
    locations: places.locations,
    // A department belongs to one property; ones without a property cannot be matched.
    departments: places.departments.flatMap((d) =>
      d.location_id ? [{ id: d.id, name: d.name, locationId: d.location_id }] : [],
    ),
    positions: positions.data ?? [],
    memberEmails: new Set(),
    elsewhereEmails: new Set(),
    invitedEmails: new Set((invitations.data ?? []).map((i) => i.email.toLowerCase())),
  };
  // Which of the file's usable addresses are already in the team? Only those are asked about.
  const usable = parsePeopleRows(cells, context).rows.filter((r) => r.status !== "problem");
  if (usable.length > 0) {
    const emails = { p_org: orgId, p_emails: usable.map((r) => r.email) };
    const [taken, elsewhere] = await Promise.all([
      supabase.rpc("staff_email_taken", emails),
      supabase.rpc("invitations_open_elsewhere", emails),
    ]);
    if (taken.error) dbError(t, taken.error);
    // PGRST202: the database does not have this check yet; sending still refuses the address.
    if (elsewhere.error && elsewhere.error.code !== "PGRST202") dbError(t, elsewhere.error);
    context.memberEmails = new Set(taken.data ?? []);
    context.elsewhereEmails = new Set(elsewhere.data ?? []);
  }
  return parsePeopleRows(cells, context);
}

/** Shows what an uploaded staff list would do. Nothing is saved. */
export async function previewPeopleImport(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async (ctx) => {
    const parsed = await readPeopleImport(fd, ctx);
    return { message: "", data: parsed };
  });
}

/**
 * Sends invitations for every usable row of the file (read again here, never
 * taken from the browser). All rows are saved together or none are.
 */
export async function confirmPeopleImport(_: ActionResult, fd: FormData) {
  return run(fd, ["people.manage"], async (ctx) => {
    const { ws, supabase, t } = ctx;
    const parsed = await readPeopleImport(fd, ctx);
    if (parsed.problems.length > 0) throw new ActionError(t("people.import.nothingToSend"));
    const send = parsed.rows.filter((r) => r.status === "ready" || r.status === "invited");
    if (send.length === 0) throw new ActionError(t("people.import.nothingToSend"));
    const origin = await siteOrigin();
    const links: { email: string; name: string | null; link: string }[] = [];
    const rows = send.map((r) => {
      const token = randomBytes(32).toString("base64url");
      links.push({ email: r.email, name: r.fullName, link: `${origin}/invite/${token}` });
      return {
        email: r.email,
        role_id: r.roleId,
        location_id: r.locationId,
        department_id: r.departmentId,
        job_position_id: r.positionId,
        starts_on: r.startsOn,
        full_name: r.fullName,
        token_hash: createHash("sha256").update(token, "utf8").digest("hex"),
      };
    });
    const { error } = await supabase.rpc("invite_import", {
      p_org: ws.organisation.id,
      p_rows: rows,
    });
    if (error) inviteError(t, error);
    return {
      message: t("people.import.sent", { count: links.length }),
      data: { links },
    };
  });
}
