"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { BULK_MAX, groupReasons, runEach } from "@/core/bulk";
import { mondayOf } from "@/modules/rota/week";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type ActionContext,
} from "@/core/server-action";
import { NO_SUCH_FUNCTION } from "./leave-check";

/**
 * Holiday and unavailability requests. Each action goes workspace → rota module →
 * (permission) → Zod → one database function, which checks the caller again
 * (public.request_leave, request_unavailability, withdraw_request, decide_request,
 * request_clarification, respond_clarification).
 */
const NS = "requests";
const blank = (v: unknown) => (v === "" || v === null || v === undefined ? null : v);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const kind = z.enum(["leave", "unavailability"]);

const leaveSchema = z
  .object({
    typeId: z.uuid(),
    startsOn: z.string().regex(DATE),
    endsOn: z.preprocess(blank, z.string().regex(DATE).nullable()),
    partDay: z.boolean(),
    start: z.preprocess(blank, z.string().regex(TIME).nullable()),
    end: z.preprocess(blank, z.string().regex(TIME).nullable()),
    note: z.string().trim().max(300).default(""),
  })
  .transform((d) => ({ ...d, endsOn: d.partDay ? d.startsOn : (d.endsOn ?? d.startsOn) }));

export async function requestLeave(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "rota" }, async ({ ws, supabase, t }) => {
    const parsed = leaveSchema.safeParse({
      typeId: fd.get("typeId"),
      startsOn: fd.get("startsOn"),
      endsOn: fd.get("endsOn"),
      partDay: fd.get("partDay") === "part",
      start: fd.get("start"),
      end: fd.get("end"),
      note: fd.get("note") ?? "",
    });
    if (!parsed.success) throw new ActionError(t("errors.leave"));
    const d = parsed.data;
    if (d.endsOn < d.startsOn) throw new ActionError(t("errors.dates"));
    if (d.partDay && (!d.start || !d.end || d.end <= d.start))
      throw new ActionError(t("errors.times"));
    const { data, error } = await supabase.rpc("request_leave", {
      p_org: ws.organisation.id,
      p_type: d.typeId,
      p_from: d.startsOn,
      p_to: d.endsOn,
      p_start_time: d.partDay ? d.start : null,
      p_end_time: d.partDay ? d.end : null,
      p_note: d.note || null,
    });
    if (error) await throwDbError(error);
    const { data: row } = await supabase
      .from("leave_requests")
      .select("status")
      .eq("id", data ?? "")
      .maybeSingle();
    return { message: t(row?.status === "approved" ? "leaveBooked" : "leaveSent") };
  });
}

const unavailabilitySchema = z
  .object({
    repeat: z.enum(["once", "weekly"]),
    weekday: z.preprocess(blank, z.coerce.number().int().min(1).max(7).nullable()),
    from: z.preprocess(blank, z.string().regex(DATE).nullable()),
    to: z.preprocess(blank, z.string().regex(DATE).nullable()),
    allDay: z.boolean(),
    start: z.preprocess(blank, z.string().regex(TIME).nullable()),
    end: z.preprocess(blank, z.string().regex(TIME).nullable()),
    note: z.string().trim().max(300).default(""),
  })
  .refine((d) => d.allDay || (d.start && d.end && d.end > d.start), { path: ["start"] })
  .refine((d) => d.repeat === "weekly" || d.from !== null, { path: ["from"] })
  .refine((d) => d.repeat === "once" || d.weekday !== null, { path: ["weekday"] });

export async function requestUnavailability(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "rota" }, async ({ ws, supabase, t }) => {
    const parsed = unavailabilitySchema.safeParse({
      repeat: fd.get("repeat"),
      weekday: fd.get("weekday"),
      from: fd.get("from"),
      to: fd.get("to"),
      allDay: fd.get("allDay") === "on",
      start: fd.get("start"),
      end: fd.get("end"),
      note: fd.get("note") ?? "",
    });
    if (!parsed.success) throw new ActionError(t("errors.unavailability"));
    const d = parsed.data;
    const from = d.from;
    const to = d.repeat === "once" ? (d.to ?? d.from) : d.to;
    if (from && to && to < from) throw new ActionError(t("errors.dates"));
    const { data, error } = await supabase.rpc("request_unavailability", {
      p_org: ws.organisation.id,
      p_weekday: d.repeat === "weekly" ? d.weekday : null,
      p_from: from,
      p_to: to,
      p_start_time: d.allDay ? null : d.start,
      p_end_time: d.allDay ? null : d.end,
      p_note: d.note || null,
    });
    if (error) await throwDbError(error);
    const { data: row } = await supabase
      .from("availability")
      .select("status")
      .eq("id", data ?? "")
      .maybeSingle();
    return {
      message: t(row?.status === "approved" ? "unavailabilitySaved" : "unavailabilitySent"),
    };
  });
}

const refSchema = z.object({ kind, id: z.uuid() });

/** The person withdraws an open request, or cancels approved leave/unavailability. */
export async function withdrawRequest(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "rota" }, async ({ supabase, t }) => {
    const parsed = refSchema.safeParse({ kind: fd.get("kind"), id: fd.get("requestId") });
    if (!parsed.success) return invalidInput();
    const { data, error } = await supabase.rpc("withdraw_request", {
      p_kind: parsed.data.kind,
      p_id: parsed.data.id,
    });
    if (error) await throwDbError(error);
    return { message: t(data === "cancelled" ? "cancelled" : "withdrawn") };
  });
}

/** The person answers a manager's question; the request goes back to waiting. */
export async function respondClarification(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "rota" }, async ({ supabase, t }) => {
    const parsed = refSchema
      .extend({ note: z.string().trim().min(1).max(300) })
      .safeParse({ kind: fd.get("kind"), id: fd.get("requestId"), note: fd.get("note") ?? "" });
    if (!parsed.success) throw new ActionError(t("errors.answer"));
    const { error } = await supabase.rpc("respond_clarification", {
      p_kind: parsed.data.kind,
      p_id: parsed.data.id,
      p_note: parsed.data.note,
    });
    if (error) await throwDbError(error);
    return { message: t("answered") };
  });
}

const decisionSchema = refSchema.extend({
  decision: z.enum(["approve", "decline", "clarify"]),
  note: z.string().trim().max(300).default(""),
  internalNote: z.string().trim().max(500).default(""),
  overlap: z.enum(["keep", "vacate"]).default("keep"),
});

/** What decide_leave_with_shifts did with the clashing shifts. */
type Decided = { opened?: number; kept?: number; elsewhere?: number } | null;

/**
 * Approves one leave request. While the database is older than the app, the plain approval is
 * used: `plain` says that nothing is known about their shifts and that they were left as they are.
 */
async function approveLeave(
  supabase: ActionContext["supabase"],
  d: { id: string; note: string; internalNote?: string; overlap: "keep" | "vacate" },
) {
  const notes = { p_note: d.note || null, p_internal_note: d.internalNote || null };
  const { data, error } = await supabase.rpc("decide_leave_with_shifts", {
    p_id: d.id,
    ...notes,
    p_overlap: d.overlap,
  });
  const plain = error?.code === NO_SUCH_FUNCTION;
  if (plain) {
    const old = await supabase.rpc("decide_request", {
      p_kind: "leave",
      p_id: d.id,
      p_approve: true,
      ...notes,
    });
    if (old.error) await throwDbError(old.error);
  } else if (error) await throwDbError(error);
  const { opened = 0, kept = 0, elsewhere = 0 } = (data as Decided) ?? {};
  return { opened, kept, elsewhere, plain };
}

/** A rota manager approves, declines or asks a question (with an internal note). */
export async function decideRequest(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "rota", permissions: ["rota.manage"] },
    async ({ supabase, t, base }) => {
      const parsed = decisionSchema.safeParse({
        kind: fd.get("kind"),
        id: fd.get("requestId"),
        decision: fd.get("decision"),
        // The reason beside "Yes, decline" starts from the form's note, so it is the one to keep.
        note:
          (fd.get("decision") === "decline" ? fd.get("declineReason") : null) ??
          fd.get("note") ??
          "",
        internalNote: fd.get("internalNote") ?? "",
        overlap: fd.get("overlap") ?? undefined,
      });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      if (d.decision === "clarify") {
        if (!d.note) throw new ActionError(t("errors.question"));
        const { error } = await supabase.rpc("request_clarification", {
          p_kind: d.kind,
          p_id: d.id,
          p_note: d.note,
          p_internal_note: d.internalNote || null,
        });
        if (error) await throwDbError(error);
        return { message: t("asked") };
      }
      if (d.kind === "leave" && d.decision === "approve") {
        const { opened, kept, elsewhere, plain } = await approveLeave(supabase, d);
        const message = [
          t("approved"),
          opened ? t("check.opened", { n: opened }) : null,
          kept ? t("check.kept", { n: kept }) : null,
          elsewhere ? t("check.elsewhere", { n: elsewhere }) : null,
          plain && d.overlap === "vacate" ? t("check.notOpened") : null,
        ]
          .filter(Boolean)
          .join(" ");
        if (!opened && !kept && !plain) return { message };
        const { data: row } = await supabase
          .from("leave_requests")
          .select("starts_on")
          .eq("id", d.id)
          .maybeSingle();
        return {
          message,
          next: {
            href: `${base}/rota${row ? `?week=${mondayOf(row.starts_on)}` : ""}`,
            label: t("review.openRota"),
          },
        };
      }
      const { error } = await supabase.rpc("decide_request", {
        p_kind: d.kind,
        p_id: d.id,
        p_approve: d.decision === "approve",
        p_note: d.note || null,
        p_internal_note: d.internalNote || null,
      });
      if (error) await throwDbError(error);
      return { message: t(d.decision === "approve" ? "approved" : "declined") };
    },
  );
}

const bulkSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(BULK_MAX),
  note: z.string().trim().max(300).default(""),
});

/**
 * A rota manager approves several leave requests at once. Each goes through the same
 * database function as a single approval (decide_request checks who may decide it and that
 * it is still waiting), one after another; the ones that fail are reported with the reason.
 */
export async function approveLeaveRequests(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "rota", permissions: ["rota.manage"] },
    async ({ supabase, t, base }) => {
      const parsed = bulkSchema.safeParse({
        ids: fd.getAll("requestId"),
        note: fd.get("note") ?? "",
      });
      if (!parsed.success) throw new ActionError(t("bulk.choose"));
      const { ids, note } = parsed.data;
      let withShifts = 0;
      let withElsewhere = 0;
      const out = await runEach(
        ids,
        async (id) => {
          const { kept, elsewhere } = await approveLeave(supabase, { id, note, overlap: "keep" });
          if (kept) withShifts += 1;
          if (elsewhere) withElsewhere += 1;
        },
        (e) => (e instanceof ActionError ? e.message : t("bulk.unknown")),
      );
      if (out.done === 0) {
        const reasons = groupReasons(out.failed).map((r) => r.reason);
        throw new ActionError(t("bulk.noneApproved", { reasons: reasons.join(" ") }));
      }
      return {
        message: [
          out.failed.length
            ? t("bulk.partly", { done: out.done, failed: out.failed.length })
            : t("bulk.approved", { done: out.done }),
          withShifts ? t("bulk.withShifts", { n: withShifts }) : null,
          withElsewhere ? t("bulk.withElsewhere", { n: withElsewhere }) : null,
        ]
          .filter(Boolean)
          .join(" "),
        ...(withShifts ? { next: { href: `${base}/rota`, label: t("review.openRota") } } : {}),
        data: out,
      };
    },
  );
}
