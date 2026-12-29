"use server";

import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { formatPence, poundsToPence } from "@/core/money";
import { ForbiddenError } from "@/core/permissions";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Translate,
} from "@/core/server-action";
import { readSeen } from "@/core/seen";
import { can, type Workspace } from "@/core/tenancy";
import { londonLocalToIso } from "@/core/time";
import {
  EVENT_STATUSES,
  EVENT_TYPES,
  LAYOUTS,
  MAX_SHEET_ROWS,
  SHEET_SECTIONS,
  parseWhole,
} from "./constants";
import { changedAnswers, postedAnswers } from "./fields";
import { pickSaveWarning, savedDestination } from "./save-warnings";
import { loaded } from "@/lib/supabase/loaded";

const NS = "events";

/** A database refusal says whose work this is; anything else is reported as usual. */
async function throwRefused(error: Parameters<typeof throwDbError>[0]): Promise<never> {
  if (error.code !== "42501") return throwDbError(error);
  const t = await getTranslations("events.departmentLimits");
  throw new ActionError(t("refused"));
}

const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || v === null || (typeof v === "string" && v.trim() === "")
    ? null
    : v;
const optionalText = (max: number) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable());
const optionalUuid = z.preprocess(emptyToNull, z.uuid().nullable());
const optionalDate = z.preprocess(
  emptyToNull,
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
);
const optionalString = z.preprocess(emptyToNull, z.string().trim().max(40).nullable());

function fields(fd: FormData, names: string[]) {
  return Object.fromEntries(names.map((n) => [n, fd.get(n)]));
}

/** The most an event's total or deposit can be: the database's own limit (ev_event_details). */
const MAX_EVENT_PENCE = 100_000_000;

/** "", null → null; "0" → 0; otherwise pounds → pence (or an error). */
function moneyToPence(value: string | null, t: Translate): number | null {
  if (value === null) return null;
  if (/^[£\s]*0+(\.0{1,2})?$/.test(value)) return 0;
  const pence = poundsToPence(value);
  if (pence === null) throw new ActionError(t("errors.money"));
  if (pence > MAX_EVENT_PENCE)
    throw new ActionError(t("errors.moneyMax", { max: formatPence(MAX_EVENT_PENCE) }));
  return pence;
}

function wholeOrNull(value: string | null, message: string, min = 0, max = 10000): number | null {
  const n = parseWhole(value);
  if (n === null) return null;
  if (Number.isNaN(n) || n < min || n > max) throw new ActionError(message);
  return n;
}

/** Managers and sheet writers may change a booking's working sheet, answers and template. */
function requireSheetWriter(ws: Workspace) {
  if (!can(ws, "events.manage") && !can(ws, "events.sheets")) {
    throw new ForbiddenError("events.sheets");
  }
}

const answersSchema = z.record(z.uuid(), z.string().max(500));
const postedAnswersSchema = z.object({ answers: answersSchema, answersInitial: answersSchema });

/**
 * The extra-detail answers a form posted (null when it had no extra details section). Answers
 * that cannot be read get their own message rather than the generic "check the form".
 */
function readAnswers(fd: FormData, t: (key: string) => string) {
  const posted = postedAnswers(fd);
  if (!posted) return null;
  const parsed = postedAnswersSchema.safeParse(posted);
  if (!parsed.success) throw new ActionError(t("errors.answers"));
  return parsed.data;
}

// Messages the database raises (P0001) that the page words more helpfully.
const UNKNOWN_TEMPLATE = "Unknown template.";
const TEMPLATE_NAME_TAKEN = "There is already a template with this name.";

// Rooms -------------------------------------------------------------------------------

export async function saveSpace(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({
          spaceId: optionalUuid,
          locationId: optionalUuid,
          name: z.string().trim().min(2).max(80),
          seated: optionalString,
          standing: optionalString,
          notes: optionalText(1000),
        })
        .safeParse(fields(fd, ["spaceId", "locationId", "name", "seated", "standing", "notes"]));
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      if (!d.spaceId && !d.locationId) return invalidInput();
      const { error } = await supabase.rpc("ev_save_space", {
        p_organisation_id: ws.organisation.id,
        p_space_id: d.spaceId,
        p_location_id: d.locationId,
        p_name: d.name,
        p_capacity_seated: wholeOrNull(d.seated, t("errors.capacity"), 1, 5000),
        p_capacity_standing: wholeOrNull(d.standing, t("errors.capacity"), 1, 10000),
        p_notes: d.notes,
      });
      if (error) await throwRefused(error);
    },
  );
}

export async function setSpaceArchived(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ spaceId: z.uuid(), archived: z.enum(["0", "1"]) })
        .safeParse(fields(fd, ["spaceId", "archived"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("ev_set_space_archived", {
        p_organisation_id: ws.organisation.id,
        p_space_id: parsed.data.spaceId,
        p_archived: parsed.data.archived === "1",
      });
      if (error) await throwRefused(error);
    },
  );
}

// Bookings ----------------------------------------------------------------------------

export async function saveEvent(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase, t, base }) => {
      const parsed = z
        .object({
          eventId: optionalUuid,
          enquiryId: optionalUuid,
          locationId: optionalUuid,
          spaceId: optionalUuid,
          title: z.string().trim().min(2).max(120),
          eventType: z.enum(EVENT_TYPES),
          startsAt: z.string().min(1),
          endsAt: z.string().min(1),
          guests: z.string().trim().min(1),
          finalNumbersDue: optionalDate,
          layout: z.preprocess(emptyToNull, z.enum(LAYOUTS).nullable()),
          teamNotes: optionalText(2000),
          coordinatorId: optionalUuid,
          contactName: optionalText(120),
          company: optionalText(120),
          phone: optionalText(40),
          email: z.preprocess(emptyToNull, z.email().max(200).nullable()),
          quoted: optionalString,
          deposit: optionalString,
          depositDueOn: optionalDate,
          depositPaidOn: optionalDate,
          salesNotes: optionalText(2000),
          templateId: optionalUuid,
          // When the details on the page were saved: an acceptance since then is not overwritten.
          seen: z.preprocess(emptyToNull, z.iso.datetime({ offset: true }).nullable()),
        })
        .safeParse({
          ...fields(fd, [
            "seen",
            "eventId",
            "enquiryId",
            "locationId",
            "spaceId",
            "title",
            "eventType",
            "startsAt",
            "endsAt",
            "guests",
            "finalNumbersDue",
            "layout",
            "teamNotes",
            "coordinatorId",
            "contactName",
            "company",
            "phone",
            "email",
            "quoted",
            "deposit",
            "depositDueOn",
            "depositPaidOn",
            "salesNotes",
            "templateId",
          ]),
        });
      if (!parsed.success) return invalidInput();
      // No extra fields means no extra details section: nothing to save.
      const posted = readAnswers(fd, t) ?? { answers: {}, answersInitial: {} };
      const d = { ...parsed.data, ...posted };
      if (!d.eventId && !d.locationId) return invalidInput();
      const startsAt = londonLocalToIso(d.startsAt);
      const endsAt = londonLocalToIso(d.endsAt);
      if (!startsAt || !endsAt || endsAt <= startsAt) throw new ActionError(t("errors.times"));
      const guests = wholeOrNull(d.guests, t("errors.guests"), 1, 10000);
      if (guests === null) throw new ActionError(t("errors.guests"));
      const booking = {
        p_organisation_id: ws.organisation.id,
        p_space_id: d.spaceId,
        p_title: d.title,
        p_event_type: d.eventType,
        p_starts_at: startsAt,
        p_ends_at: endsAt,
        p_guests: guests,
        p_final_numbers_due: d.finalNumbersDue,
        p_layout: d.layout,
        p_team_notes: d.teamNotes,
        p_coordinator_id: d.coordinatorId,
        p_details: {
          contact_name: d.contactName,
          company: d.company,
          phone: d.phone,
          email: d.email,
          quoted_total_pence: moneyToPence(d.quoted, t),
          deposit_pence: moneyToPence(d.deposit, t),
          deposit_due_on: d.depositDueOn,
          deposit_paid_on: d.depositPaidOn,
          sales_notes: d.salesNotes,
          ...(d.eventId ? { seen: d.seen } : {}),
        },
      };
      // From an enquiry: the booking and the answer are saved together, once, at its own property.
      const { data, error } =
        d.enquiryId && !d.eventId
          ? await supabase.rpc("ev_book_enquiry", { ...booking, p_enquiry_id: d.enquiryId })
          : await supabase.rpc("ev_save_event", {
              ...booking,
              p_event_id: d.eventId,
              p_location_id: d.locationId,
            });
      if (error) await throwRefused(error);
      const eventId = String(data);
      const answerChanges = changedAnswers(d.answersInitial, d.answers);
      let answersFailed = false;
      let templateFailed = false;
      // The booking is already saved: a failure below must not stop the redirect, or a retry
      // from the still-empty create form would book it twice.
      if (answerChanges.length > 0) {
        const { error: answersError } = await supabase.rpc("ev_save_field_values", {
          p_organisation_id: ws.organisation.id,
          p_event_id: eventId,
          p_values: answerChanges,
        });
        if (answersError) {
          answersFailed = true;
          console.error("[action] saveEvent answers failed", { code: answersError.code });
        }
      }
      // A template is only applied when creating.
      if (!d.eventId && d.templateId) {
        const { error: templateError } = await supabase.rpc("ev_apply_template", {
          p_organisation_id: ws.organisation.id,
          p_event_id: eventId,
          p_template_id: d.templateId,
        });
        if (templateError) {
          templateFailed = true;
          console.error("[action] saveEvent template failed", { code: templateError.code });
        }
      }
      destination = savedDestination(
        base,
        eventId,
        pickSaveWarning({ answersFailed, templateFailed }),
      );
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

/** Declined, spam, or back to new. Nobody outside is told: the page says so. */
export async function answerEnquiry(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: "events.enquiries", module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({ enquiryId: z.uuid(), status: z.enum(["new", "declined", "spam"]) })
        .safeParse(fields(fd, ["enquiryId", "status"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("ev_answer_enquiry", {
        p_org: ws.organisation.id,
        p_enquiry: parsed.data.enquiryId,
        p_status: parsed.data.status,
      });
      if (error) await throwRefused(error);
      return { message: t(`answered.${parsed.data.status}`) };
    },
  );
}

export async function setEventStatus(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({
          eventId: z.uuid(),
          status: z.enum(EVENT_STATUSES),
          reason: optionalText(500),
        })
        .safeParse(fields(fd, ["eventId", "status", "reason"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("ev_set_status", {
        p_organisation_id: ws.organisation.id,
        p_event_id: parsed.data.eventId,
        p_status: parsed.data.status,
        p_reason: parsed.data.reason,
      });
      if (error) await throwRefused(error);
    },
  );
}

/** How long a provisional booking is held (empty: no end date). It reminds; it never releases. */
export async function setHold(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ eventId: z.uuid(), holdUntil: optionalDate })
        .safeParse(fields(fd, ["eventId", "holdUntil"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("ev_set_hold", {
        p_organisation_id: ws.organisation.id,
        p_event_id: parsed.data.eventId,
        p_hold_until: parsed.data.holdUntil,
      });
      if (error) await throwRefused(error);
    },
  );
}

export async function setFinalNumbers(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({ eventId: z.uuid(), finalGuests: optionalString })
        .safeParse(fields(fd, ["eventId", "finalGuests"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("ev_set_final_numbers", {
        p_organisation_id: ws.organisation.id,
        p_event_id: parsed.data.eventId,
        p_final_guests: wholeOrNull(parsed.data.finalGuests, t("errors.guests"), 0, 10000),
      });
      if (error) await throwRefused(error);
    },
  );
}

// Function sheet ------------------------------------------------------------------------

const lineSchema = z.object({
  id: z.uuid().optional(),
  section: z.enum(SHEET_SECTIONS),
  at_time: z.preprocess(
    emptyToNull,
    z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .nullable(),
  ),
  description: z.string().trim().min(1).max(300),
  quantity: z.number().int().min(0).max(100000).nullable(),
  unit_price_pence: z.number().int().min(0).max(10000000).nullable(),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable()),
});
const dietarySchema = z.object({
  guest_label: z.string().trim().min(1).max(80),
  guests: z.number().int().min(1).max(1000),
  requirement: z.string().trim().min(2).max(300),
  allergens: z.array(z.string().max(40)).max(14),
});

function parseJson(value: FormDataEntryValue | null): unknown {
  try {
    return JSON.parse(String(value ?? ""));
  } catch {
    return null;
  }
}

export async function saveSheet(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "events" }, async ({ ws, supabase, t }) => {
    requireSheetWriter(ws);
    const parsed = z
      .object({
        eventId: z.uuid(),
        lines: z.array(lineSchema).max(MAX_SHEET_ROWS),
        dietary: z.array(dietarySchema).max(MAX_SHEET_ROWS),
        seen: z.array(z.uuid()).max(MAX_SHEET_ROWS),
        // What those lines said (see seenLines); the database compares it with what is stored.
        linesSeen: z.record(
          z.uuid(),
          z.array(z.union([z.string(), z.number(), z.null()])).length(6),
        ),
      })
      .safeParse({
        eventId: fd.get("eventId"),
        lines: parseJson(fd.get("lines")),
        dietary: parseJson(fd.get("dietary")),
        seen: parseJson(fd.get("seen")),
        linesSeen: parseJson(fd.get("linesSeen")),
      });
    if (!parsed.success) throw new ActionError(t("errors.sheet"));
    const { error } = await supabase.rpc("ev_save_sheet", {
      p_organisation_id: ws.organisation.id,
      p_event_id: parsed.data.eventId,
      p_lines: parsed.data.lines,
      p_dietary: parsed.data.dietary,
      p_seen: parsed.data.seen,
      p_dietary_seen: readSeen(fd, "dietarySeen"),
      p_lines_seen: parsed.data.linesSeen,
    });
    if (error) await throwRefused(error);
    return { status: "success", message: t("sheet.savedDraft") };
  });
}

export async function issueSheet(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase, base }) => {
      const parsed = z
        .object({ eventId: z.uuid(), note: optionalText(500) })
        .safeParse(fields(fd, ["eventId", "note"]));
      if (!parsed.success) return invalidInput();
      const { data, error } = await supabase.rpc("ev_issue_sheet", {
        p_organisation_id: ws.organisation.id,
        p_event_id: parsed.data.eventId,
        p_change_note: parsed.data.note,
      });
      if (error) await throwRefused(error);
      destination = `${base}/events/${parsed.data.eventId}/sheet?v=${data}&issued=1`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

// Tasks ----------------------------------------------------------------------------------

export async function saveTask(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({
          taskId: optionalUuid,
          eventId: optionalUuid,
          title: z.string().trim().min(2).max(200),
          dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          assigneeId: optionalUuid,
        })
        .safeParse(fields(fd, ["taskId", "eventId", "title", "dueOn", "assigneeId"]));
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      if (!d.taskId && !d.eventId) return invalidInput();
      const { error } = await supabase.rpc("ev_save_task", {
        p_organisation_id: ws.organisation.id,
        p_task_id: d.taskId,
        p_event_id: d.eventId,
        p_title: d.title,
        p_due_on: d.dueOn,
        p_assignee_id: d.assigneeId,
      });
      if (error) await throwRefused(error);
    },
  );
}

/** The task's owner or an events manager (the database checks which). */
export async function setTaskDone(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "events" }, async ({ ws, supabase }) => {
    const parsed = z
      .object({ taskId: z.uuid(), done: z.enum(["0", "1"]) })
      .safeParse(fields(fd, ["taskId", "done"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("ev_set_task_done", {
      p_organisation_id: ws.organisation.id,
      p_task_id: parsed.data.taskId,
      p_done: parsed.data.done === "1",
    });
    if (error) await throwRefused(error);
  });
}

export async function deleteTask(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z.object({ taskId: z.uuid() }).safeParse(fields(fd, ["taskId"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("ev_delete_task", {
        p_organisation_id: ws.organisation.id,
        p_task_id: parsed.data.taskId,
      });
      if (error) await throwRefused(error);
    },
  );
}

// Extra fields, answers and templates ------------------------------------------------------

export async function saveField(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ fieldId: optionalUuid, name: z.string().trim().min(2).max(60) })
        .safeParse(fields(fd, ["fieldId", "name"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("ev_save_field", {
        p_organisation_id: ws.organisation.id,
        p_field_id: parsed.data.fieldId,
        p_name: parsed.data.name,
      });
      if (error) await throwRefused(error);
    },
  );
}

export async function setFieldArchived(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ fieldId: z.uuid(), archived: z.enum(["0", "1"]) })
        .safeParse(fields(fd, ["fieldId", "archived"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("ev_set_field_archived", {
        p_organisation_id: ws.organisation.id,
        p_field_id: parsed.data.fieldId,
        p_archived: parsed.data.archived === "1",
      });
      if (error) await throwRefused(error);
    },
  );
}

export async function moveField(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ fieldId: z.uuid(), direction: z.enum(["up", "down"]) })
        .safeParse(fields(fd, ["fieldId", "direction"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("ev_move_field", {
        p_organisation_id: ws.organisation.id,
        p_field_id: parsed.data.fieldId,
        p_direction: parsed.data.direction,
      });
      if (error) await throwRefused(error);
    },
  );
}

/**
 * Saves a booking's answers; only values that differ from when the form opened are sent. A form
 * with no extra details section (the business has no extra fields) has nothing to save.
 */
export async function saveFieldValues(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "events" }, async ({ ws, supabase, t }) => {
    requireSheetWriter(ws);
    const posted = readAnswers(fd, t);
    if (!posted) return;
    const eventId = z.uuid().safeParse(fd.get("eventId"));
    if (!eventId.success) return invalidInput();
    const changes = changedAnswers(posted.answersInitial, posted.answers);
    if (changes.length === 0) return;
    const { error } = await supabase.rpc("ev_save_field_values", {
      p_organisation_id: ws.organisation.id,
      p_event_id: eventId.data,
      p_values: changes,
    });
    if (error) await throwRefused(error);
  });
}

const templateLineSchema = lineSchema.omit({ id: true });
const templateFieldValuesSchema = z.record(z.uuid(), z.string().trim().max(500));

export async function saveTemplate(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase, t }) => {
      const fieldValues = templateFieldValuesSchema.safeParse(
        parseJson(fd.get("fieldValues") ?? "{}"),
      );
      if (!fieldValues.success) throw new ActionError(t("errors.answers"));
      const parsed = z
        .object({
          templateId: optionalUuid,
          name: z.string().trim().min(2).max(80),
          eventType: z.preprocess(emptyToNull, z.enum(EVENT_TYPES).nullable()),
          lines: z.array(templateLineSchema).max(MAX_SHEET_ROWS),
        })
        .safeParse({
          ...fields(fd, ["templateId", "name", "eventType"]),
          lines: parseJson(fd.get("lines") ?? "[]"),
        });
      if (!parsed.success) throw new ActionError(t("errors.template"));
      const d = parsed.data;
      const answers = Object.fromEntries(
        Object.entries(fieldValues.data).filter(([, v]) => v !== ""),
      );
      const { error } = await supabase.rpc("ev_save_template", {
        p_organisation_id: ws.organisation.id,
        p_template_id: d.templateId,
        p_name: d.name,
        p_event_type: d.eventType,
        p_field_values: answers,
        p_lines: d.lines,
      });
      if (error) await throwRefused(error);
    },
  );
}

export async function setTemplateArchived(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ templateId: z.uuid(), archived: z.enum(["0", "1"]) })
        .safeParse(fields(fd, ["templateId", "archived"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("ev_set_template_archived", {
        p_organisation_id: ws.organisation.id,
        p_template_id: parsed.data.templateId,
        p_archived: parsed.data.archived === "1",
      });
      if (error) await throwRefused(error);
    },
  );
}

export async function duplicateTemplate(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "events", permissions: ["events.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z.object({ templateId: z.uuid() }).safeParse(fields(fd, ["templateId"]));
      if (!parsed.success) return invalidInput();
      const { data: source, error: readError } = await supabase
        .from("ev_sheet_templates")
        .select("name, event_type, field_values, lines")
        .eq("organisation_id", ws.organisation.id)
        .eq("id", parsed.data.templateId)
        .maybeSingle();
      if (readError) await throwRefused(readError);
      if (!source) throw new ActionError(t("errors.template"));
      const suffix = t("templates.copySuffix");
      const name = `${source.name.slice(0, Math.max(0, 80 - suffix.length))}${suffix}`;
      const { error } = await supabase.rpc("ev_save_template", {
        p_organisation_id: ws.organisation.id,
        p_template_id: null,
        p_name: name,
        p_event_type: source.event_type,
        p_field_values: source.field_values,
        p_lines: source.lines,
      });
      if (error?.code === "P0001" && error.message === TEMPLATE_NAME_TAKEN) {
        throw new ActionError(t("errors.templateCopyExists", { name }));
      }
      if (error) await throwRefused(error);
    },
  );
}

export async function applyTemplate(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "events" }, async ({ ws, supabase, t }) => {
    requireSheetWriter(ws);
    const parsed = z
      .object({ eventId: z.uuid(), templateId: z.uuid() })
      .safeParse(fields(fd, ["eventId", "templateId"]));
    if (!parsed.success) return invalidInput();
    const { data, error } = await supabase.rpc("ev_apply_template", {
      p_organisation_id: ws.organisation.id,
      p_event_id: parsed.data.eventId,
      p_template_id: parsed.data.templateId,
    });
    if (error?.code === "P0001" && error.message === UNKNOWN_TEMPLATE) {
      throw new ActionError(t("errors.templateGone"));
    }
    if (error) await throwRefused(error);
    const result = (data ?? {}) as { lines_added?: number; answers_filled?: number };
    return {
      status: "success",
      message: t("templateApplied", {
        lines: result.lines_added ?? 0,
        answers: result.answers_filled ?? 0,
      }),
    };
  });
}

// Sharing the function sheet ----------------------------------------------------------

/** Managers and sheet writers choose who can read an event's issued sheet. */
export async function setSheetReaders(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "events" }, async ({ ws, supabase, t }) => {
    requireSheetWriter(ws);
    // The database enforces the limits (20 departments, 50 people) with a readable message.
    const parsed = z
      .object({
        eventId: z.uuid(),
        departmentIds: z.array(z.uuid()).max(500),
        userIds: z.array(z.uuid()).max(500),
      })
      .safeParse({
        eventId: fd.get("eventId"),
        departmentIds: fd.getAll("departmentIds"),
        userIds: fd.getAll("userIds"),
      });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("ev_set_sheet_readers", {
      p_organisation_id: ws.organisation.id,
      p_event_id: parsed.data.eventId,
      p_department_ids: parsed.data.departmentIds,
      p_user_ids: parsed.data.userIds,
    });
    if (error) await throwRefused(error);
    return { status: "success", message: t("readers.saved") };
  });
}

/**
 * Records that a writer pressed Email sheet or Print or save as PDF (who, event, version, how;
 * never the contents). Called before the action itself; the page carries on if this fails.
 */
export async function logSheetShared(input: {
  orgSlug: string;
  eventId: string;
  version: number;
  via: "email" | "pdf";
}): Promise<{ ok: boolean }> {
  const parsed = z
    .object({
      orgSlug: z.string().min(1).max(100),
      eventId: z.uuid(),
      version: z.number().int().min(1).max(1_000_000),
      via: z.enum(["email", "pdf"]),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false };
  const result = await runAction(
    { orgSlug: parsed.data.orgSlug },
    { namespace: NS, module: "events", revalidate: false },
    async ({ ws, supabase }) => {
      requireSheetWriter(ws);
      const { error } = await supabase.rpc("log_export", {
        p_org: ws.organisation.id,
        p_kind: "event_sheet",
        p_detail: {
          event_id: parsed.data.eventId,
          version: parsed.data.version,
          via: parsed.data.via,
        },
      });
      if (error) {
        console.error("[events] sheet share not logged", { code: error.code });
        throw new ActionError("not logged");
      }
    },
  );
  return { ok: result.status === "success" };
}

// Menus ----------------------------------------------------------------------------------

/** Managers and menu holders may attach and withdraw menus (the database checks the property). */
function requireMenuWriter(ws: Workspace) {
  if (!can(ws, "events.manage") && !can(ws, "events.menu")) {
    throw new ForbiddenError("events.menu");
  }
}

/**
 * Records a file the browser has already uploaded to the event-menus bucket as the next menu
 * version. The path is checked again by the database (own folder, this business and event).
 */
export async function addMenu(input: {
  orgSlug: string;
  eventId: string;
  filePath: string;
  fileName: string;
}): Promise<ActionResult> {
  const parsed = z
    .object({
      orgSlug: z.string().min(1).max(100),
      eventId: z.uuid(),
      filePath: z.string().min(1).max(400),
      fileName: z.string().trim().min(1).max(200),
    })
    .safeParse(input);
  return runAction(
    { orgSlug: String(input?.orgSlug ?? "") },
    { namespace: NS, module: "events" },
    async ({ ws, supabase, t }) => {
      requireMenuWriter(ws);
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("ev_add_menu", {
        p_organisation_id: ws.organisation.id,
        p_event_id: d.eventId,
        p_file_path: d.filePath,
        p_file_name: d.fileName,
      });
      if (error) await throwRefused(error);
      return { status: "success", message: t("menu.added") };
    },
  );
}

/** Withdraws a menu version (hidden from the team; the file and record are kept). */
export async function withdrawMenu(input: {
  orgSlug: string;
  menuId: string;
}): Promise<ActionResult> {
  const parsed = z
    .object({ orgSlug: z.string().min(1).max(100), menuId: z.uuid() })
    .safeParse(input);
  return runAction(
    { orgSlug: String(input?.orgSlug ?? "") },
    { namespace: NS, module: "events" },
    async ({ ws, supabase, t }) => {
      requireMenuWriter(ws);
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("ev_withdraw_menu", {
        p_organisation_id: ws.organisation.id,
        p_menu_id: d.menuId,
      });
      if (error) await throwRefused(error);
      return { status: "success", message: t("menu.withdrawn") };
    },
  );
}

/**
 * A 300-second signed link to one menu version. The row is read through RLS as the signed-in
 * person (so withdrawn versions and unconfirmed events stay hidden from people who may not see
 * them) and only that row's own file path is ever signed.
 */
export async function menuLink(input: { orgSlug: string; menuId: string }): Promise<ActionResult> {
  const parsed = z
    .object({ orgSlug: z.string().min(1).max(100), menuId: z.uuid() })
    .safeParse(input);
  return runAction(
    { orgSlug: String(input?.orgSlug ?? "") },
    { namespace: NS, module: "events", revalidate: false },
    async ({ ws, supabase, t }) => {
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { data: menu } = await loaded(
        supabase
          .from("ev_menus")
          .select("file_path")
          .eq("id", d.menuId)
          .eq("organisation_id", ws.organisation.id)
          .maybeSingle(),
      );
      if (!menu) throw new ActionError(t("menu.unavailable"));
      const { data, error } = await supabase.storage
        .from("event-menus")
        .createSignedUrl(menu.file_path, 300);
      if (error || !data) throw new ActionError(t("menu.unavailable"));
      return { status: "success", message: "", data: { url: data.signedUrl } };
    },
  );
}
