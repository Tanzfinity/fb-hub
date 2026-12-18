"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import type { Supabase, Translate } from "@/core/server-action";
import { can } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { PROCEDURES } from "./martyns-law";
import { PACK_TEMPLATES } from "./martyns-law-templates";
import { noticeSchema, packSchema, siteSchema } from "./martyns-law-schemas";

const NS = "regulatory";
const MODULE = "regulatory_intelligence" as const;

const text = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === "string" ? v : undefined;
};

/** 22023 is raised by the mlaw_* functions for input they refuse; the rest go through the usual map. */
async function dbError(error: PostgrestError, t: Translate): Promise<never> {
  if (error.code === "22023") throw new ActionError(t("martynsLaw.errors.invalid"));
  return throwDbError(error);
}

/** Saves a site's expected capacity and how often its drills are due. */
export async function saveMlawSite(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["regulatory.protect"] },
    async ({ ws, supabase, t }) => {
      const parsed = siteSchema.safeParse({
        locationId: text(fd, "locationId"),
        capacity: text(fd, "capacity"),
        note: text(fd, "note"),
        drillMonths: text(fd, "drillMonths"),
      });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("mlaw_save_site", {
        p_org: ws.organisation.id,
        p_location: d.locationId,
        p_capacity: d.capacity,
        p_note: d.note || null,
        p_drill_months: d.drillMonths,
      });
      if (error) await dbError(error, t);
      return { message: t("martynsLaw.site.saved") };
    },
  );
}

/** Adds an entry to the business's own log of SIA notifications. Nothing is sent to the SIA. */
export async function recordSiaNotice(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["regulatory.protect"] },
    async ({ ws, supabase, t }) => {
      const parsed = noticeSchema(londonToday()).safeParse({
        locationId: text(fd, "locationId"),
        notifiedOn: text(fd, "notifiedOn"),
        reason: text(fd, "reason"),
        note: text(fd, "note"),
      });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("mlaw_record_notice", {
        p_org: ws.organisation.id,
        p_location: d.locationId,
        p_notified_on: d.notifiedOn,
        p_reason: d.reason,
        p_note: d.note || null,
      });
      if (error) await dbError(error, t);
      return { message: t("martynsLaw.sia.saved") };
    },
  );
}

/** Archives what a failed pack creation made, so nothing half-made is left behind. */
async function undo(supabase: Supabase, org: string, sopIds: string[], templateIds: string[]) {
  const at = new Date().toISOString();
  if (sopIds.length) {
    await supabase
      .from("sop_documents")
      .update({ archived_at: at })
      .in("id", sopIds)
      .eq("organisation_id", org);
  }
  if (templateIds.length) {
    await supabase
      .from("checklist_templates")
      .update({ archived_at: at })
      .in("id", templateIds)
      .eq("organisation_id", org);
  }
}

/**
 * Makes the site's starter pack: four draft procedures (staff must read and confirm once a manager
 * publishes them) and four drill checklists, then links them to the site. The procedures stay
 * drafts so the manager adapts them to the venue before anyone sees them.
 */
export async function createMlawPack(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["regulatory.protect"] },
    async ({ ws, supabase, t }) => {
      const parsed = packSchema.safeParse({ locationId: text(fd, "locationId") });
      if (!parsed.success) return invalidInput();
      const loc = parsed.data.locationId;
      const org = ws.organisation.id;
      if (!ws.enabledModules.has("sop_library") || !ws.enabledModules.has("daily_operations")) {
        throw new ActionError(t("martynsLaw.errors.modules"));
      }
      if (!can(ws, "sops.edit") || !can(ws, "checklists.manage")) {
        throw new ActionError(t("martynsLaw.errors.packPermissions"));
      }

      const { data: rows, error: rError } = await supabase.rpc("mlaw_readiness", { p_org: org });
      if (rError) await dbError(rError, t);
      const site = (rows ?? []).filter((r) => r.location_id === loc);
      if (!site.length) return invalidInput();
      if (site.some((r) => r.pack_created_at)) {
        throw new ActionError(t("martynsLaw.errors.packExists"));
      }

      const sopIds: string[] = [];
      const templateIds: string[] = [];
      try {
        for (const procedure of PROCEDURES) {
          const pack = PACK_TEMPLATES[procedure];
          const { data: doc, error } = await supabase
            .from("sop_documents")
            .insert({ organisation_id: org, title: pack.sopTitle })
            .select("id")
            .single();
          if (error) await dbError(error, t);
          sopIds.push(doc!.id);
          const { error: vError } = await supabase.from("sop_versions").insert({
            organisation_id: org,
            document_id: doc!.id,
            version_no: 1,
            body: pack.sopBody,
            requires_acknowledgement: true,
            target_location_ids: [loc],
          });
          if (vError) await dbError(vError, t);

          const { data: templateId, error: tError } = await supabase.rpc(
            "save_checklist_template",
            {
              p_organisation_id: org,
              p_template_id: null,
              p_location_id: loc,
              p_name: pack.drillName,
              p_description: null,
              p_category: "safety",
              p_frequency: "on_demand",
              p_weekdays: [1, 2, 3, 4, 5, 6, 7],
              p_due_time: null,
              p_items: pack.drillItems,
            },
          );
          if (tError) await dbError(tError, t);
          templateIds.push(templateId as string);
        }
        const { error: lError } = await supabase.rpc("mlaw_link_pack", {
          p_org: org,
          p_location: loc,
          p_sop_ids: sopIds,
          p_template_ids: templateIds,
        });
        if (lError) await dbError(lError, t);
      } catch (error) {
        await undo(supabase, org, sopIds, templateIds);
        throw error;
      }
      return { message: t("martynsLaw.pack.created") };
    },
  );
}
