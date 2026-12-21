"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { spaAppointments } from "@/core/integrations/fixtures/mock-data";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { londonLocalToIso, londonToday } from "@/core/time";
import type { Json } from "@/lib/supabase/database.types";
import { toImportRows } from "./import";
import {
  bookSchema,
  bookingSettingsSchema,
  capacitySchema,
  closureSchema,
  consentSchema,
  consultDecideSchema,
  consultationsSchema,
  equipmentSchema,
  hoursRowSchema,
  moveSchema,
  packageSchema,
  questionsFromText,
  roomSchema,
  settingsSchema,
  statusSchema,
  treatmentExtrasSchema,
  treatmentSchema,
} from "./schemas";

// Health answers and decision notes go straight from the form to the database function.
// Nothing here logs, echoes or keeps them; runAction logs ids only, and a refusal carries
// the function's own message, which never contains a value.

const NS = "spa";
const MODULE = "spa" as const;

const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || v === null || (typeof v === "string" && v.trim() === "")
    ? null
    : v;
const optionalUuid = z.preprocess(emptyToNull, z.uuid().nullable());
const checkbox = z.preprocess((v) => v === "on" || v === "1" || v === "true", z.boolean());

function fields(fd: FormData, names: string[]) {
  return Object.fromEntries(names.map((n) => [n, fd.get(n) ?? undefined]));
}

/** The spa functions raise plain-English refusals with these codes; show them as they are. */
const SPA_CODES = new Set(["22023", "23P01", "55000"]);
async function spaDbError(error: PostgrestError): Promise<never> {
  if (SPA_CODES.has(error.code)) throw new ActionError(error.message);
  return throwDbError(error);
}

/** A London wall-clock date and time as a UTC instant (the schemas have checked the format). */
function startsAt(date: string, start: string): string {
  return londonLocalToIso(`${date}T${start}`) ?? `${date}T${start}:00Z`;
}

// Diary ---------------------------------------------------------------------------------------

export async function bookAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.book"] },
    async ({ ws, supabase, t }) => {
      const parsed = bookSchema.safeParse(
        fields(fd, [
          "locationId",
          "treatmentId",
          "therapistId",
          "roomId",
          "date",
          "start",
          "guestName",
          "stayRef",
        ]),
      );
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("spa_book", {
        p_org: ws.organisation.id,
        p_location: d.locationId,
        p_treatment: d.treatmentId,
        p_therapist: d.therapistId,
        p_room: d.roomId,
        p_starts_at: startsAt(d.date, d.start),
        p_guest_name: d.guestName,
        p_guest_stay_ref: d.stayRef,
      });
      if (error) return spaDbError(error);
      return { message: t("booked") };
    },
  );
}

export async function moveAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.book"] },
    async ({ ws, supabase, t }) => {
      const parsed = moveSchema.safeParse(
        fields(fd, ["appointmentId", "therapistId", "roomId", "date", "start"]),
      );
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("spa_move", {
        p_org: ws.organisation.id,
        p_appointment: d.appointmentId,
        p_therapist: d.therapistId,
        p_room: d.roomId,
        p_starts_at: startsAt(d.date, d.start),
      });
      if (error) return spaDbError(error);
      return { message: t("moved") };
    },
  );
}

export async function setStatusAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.book"] },
    async ({ ws, supabase }) => {
      const parsed = statusSchema.safeParse(fields(fd, ["appointmentId", "status"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("spa_set_status", {
        p_org: ws.organisation.id,
        p_appointment: parsed.data.appointmentId,
        p_status: parsed.data.status,
      });
      if (error) return spaDbError(error);
    },
  );
}

export async function recordConsentAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.book"] },
    async ({ ws, supabase, t }) => {
      const parsed = consentSchema.safeParse(fields(fd, ["appointmentId", "given"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("spa_record_consent", {
        p_org: ws.organisation.id,
        p_appointment: parsed.data.appointmentId,
        p_given: parsed.data.given,
      });
      if (error) return spaDbError(error);
      return { message: parsed.data.given ? t("consentRecorded") : t("consentWithdrawn") };
    },
  );
}

// Set-up (spa.manage) -------------------------------------------------------------------------

export async function saveRoomAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.manage"] },
    async ({ ws, supabase }) => {
      const parsed = roomSchema
        .extend({ archived: checkbox })
        .safeParse(fields(fd, ["roomId", "locationId", "name", "kind", "archived"]));
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("spa_save_room", {
        p_org: ws.organisation.id,
        p_id: d.roomId,
        p_location: d.locationId,
        p_name: d.name,
        p_kind: d.kind,
        p_archived: d.archived,
      });
      if (error) return spaDbError(error);
    },
  );
}

export async function saveTreatmentAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.manage"] },
    async ({ ws, supabase }) => {
      const parsed = treatmentSchema
        .extend({ treatmentId: optionalUuid, locationId: z.uuid(), archived: checkbox })
        .safeParse(
          fields(fd, [
            "treatmentId",
            "locationId",
            "name",
            "minutes",
            "needsConsultation",
            "code",
            "archived",
          ]),
        );
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("spa_save_treatment", {
        p_org: ws.organisation.id,
        p_id: d.treatmentId,
        p_location: d.locationId,
        p_name: d.name,
        p_minutes: d.minutes,
        p_needs_consultation: d.needsConsultation,
        p_external_code: d.code,
        p_archived: d.archived,
      });
      if (error) return spaDbError(error);
    },
  );
}

export async function setTherapistTreatmentsAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ membershipId: z.uuid(), treatments: z.array(z.uuid()).max(200) })
        .safeParse({ membershipId: fd.get("membershipId"), treatments: fd.getAll("treatments") });
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("spa_set_therapist_treatments", {
        p_org: ws.organisation.id,
        p_membership: parsed.data.membershipId,
        p_treatments: parsed.data.treatments,
      });
      if (error) return spaDbError(error);
    },
  );
}

export async function saveSettingsAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.manage"] },
    async ({ ws, supabase }) => {
      const parsed = settingsSchema.safeParse(
        fields(fd, ["locationId", "departmentId", "idleMinutes"]),
      );
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("spa_save_settings", {
        p_org: ws.organisation.id,
        p_location: d.locationId,
        p_department: d.departmentId,
        p_idle_minutes: d.idleMinutes,
      });
      if (error) return spaDbError(error);
    },
  );
}

export async function setConsultationsAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.manage"] },
    async ({ ws, supabase }) => {
      const parsed = consultationsSchema
        .extend({ locationId: z.uuid() })
        .safeParse(fields(fd, ["locationId", "enabled", "retentionMonths", "dpiaSignedOff"]));
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("spa_set_consultations", {
        p_org: ws.organisation.id,
        p_location: d.locationId,
        p_enabled: d.enabled,
        p_retention_months: d.retentionMonths,
        p_dpia_signed_off: d.dpiaSignedOff,
      });
      if (error) return spaDbError(error);
    },
  );
}

/** Publishes a new version of the consent form ("consent") or the consultation questions. */
export async function publishFormAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .discriminatedUnion("form", [
          z.object({
            form: z.literal("consent"),
            locationId: z.uuid(),
            title: z.string().trim().min(1).max(120),
            body: z.string().trim().min(1).max(10000),
          }),
          z.object({
            form: z.literal("consult"),
            locationId: z.uuid(),
            questions: z.string().max(20000),
          }),
        ])
        .safeParse(fields(fd, ["form", "locationId", "title", "body", "questions"]));
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      if (d.form === "consent") {
        const { error } = await supabase.rpc("spa_publish_consent_form", {
          p_org: ws.organisation.id,
          p_location: d.locationId,
          p_title: d.title,
          p_body: d.body,
        });
        if (error) return spaDbError(error);
      } else {
        const questions = questionsFromText(d.questions);
        if (questions.length < 1 || questions.length > 50) return invalidInput();
        const { error } = await supabase.rpc("spa_publish_consult_form", {
          p_org: ws.organisation.id,
          p_location: d.locationId,
          p_questions: questions as unknown as Json,
        });
        if (error) return spaDbError(error);
      }
      return { message: t("published") };
    },
  );
}

// Consultations (spa.consult + two-step sign-in, checked again in SQL) -------------------------

/**
 * Answers come as fields named `yn:<question id>` ("yes" / "no") or `tx:<question id>`.
 * Blank answers are left out. The function checks them against the latest form.
 */
function answersFrom(fd: FormData): Record<string, boolean | string> | null {
  const answers: Record<string, boolean | string> = {};
  for (const [key, raw] of fd.entries()) {
    if (typeof raw !== "string") return null;
    const m = /^(yn|tx):([A-Za-z0-9_-]{1,40})$/.exec(key);
    if (!m) continue;
    if (m[1] === "yn") {
      if (raw === "yes") answers[m[2]] = true;
      else if (raw === "no") answers[m[2]] = false;
      else if (raw !== "") return null;
    } else if (raw.trim() !== "") {
      if (raw.length > 2000) return null;
      answers[m[2]] = raw;
    }
  }
  return answers;
}

export async function consultEnterAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.consult"] },
    async ({ ws, supabase, t }) => {
      const id = z.uuid().safeParse(fd.get("appointmentId"));
      const answers = answersFrom(fd);
      if (!id.success || !answers) return invalidInput();
      const { error } = await supabase.rpc("spa_consult_enter", {
        p_org: ws.organisation.id,
        p_appointment: id.data,
        p_answers: answers,
      });
      if (error) return spaDbError(error);
      return { message: t("consult.saved") };
    },
  );
}

/** Opens the answers for this person (logged in SQL). Returns them to the panel only. */
export async function consultOpenAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.consult"], revalidate: false },
    async ({ ws, supabase }) => {
      const id = z.uuid().safeParse(fd.get("appointmentId"));
      if (!id.success) return invalidInput();
      const { data, error } = await supabase.rpc("spa_consult_open", {
        p_org: ws.organisation.id,
        p_appointment: id.data,
      });
      if (error) return spaDbError(error);
      return { message: "", data };
    },
  );
}

export async function consultDecideAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.consult"] },
    async ({ ws, supabase, t }) => {
      const parsed = consultDecideSchema.extend({ appointmentId: z.uuid() }).safeParse({
        appointmentId: fd.get("appointmentId"),
        decision: fd.get("decision"),
        note: fd.get("note") ?? "",
      });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("spa_consult_decide", {
        p_org: ws.organisation.id,
        p_appointment: d.appointmentId,
        p_decision: d.decision,
        p_note: d.note.trim() === "" ? null : d.note,
      });
      if (error) return spaDbError(error);
      return { message: t("consult.decided") };
    },
  );
}

// Booking system ------------------------------------------------------------------------------

/**
 * Reads the property's connected booking system and imports its bookings. Only the practice
 * connection can be read in v0; its records go through the same allow-list as a real one.
 */
export async function importAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.manage", "integrations.manage"] },
    async ({ ws, supabase, t }) => {
      const locationId = z.uuid().safeParse(fd.get("locationId"));
      if (!locationId.success) return invalidInput();
      const { data: conn, error: connError } = await supabase
        .from("integration_connections")
        .select("id, provider")
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", locationId.data)
        .eq("kind", "spa_booking")
        .eq("status", "active")
        .limit(1)
        .maybeSingle();
      if (connError) return throwDbError(connError);
      if (!conn) throw new ActionError(t("import.noConnection"));
      if (conn.provider !== "mock_spa_booking") throw new ActionError(t("import.notReadable"));
      const rows = toImportRows(spaAppointments(londonToday()));
      const { data, error } = await supabase.rpc("spa_import", {
        p_org: ws.organisation.id,
        p_connection: conn.id,
        p_location: locationId.data,
        p_rows: rows as unknown as Json,
      });
      if (error) return spaDbError(error);
      const r = (data ?? {}) as { created?: number; updated?: number; unmapped?: number };
      return {
        message: t("import.done", {
          created: r.created ?? 0,
          updated: r.updated ?? 0,
          unmapped: r.unmapped ?? 0,
        }),
      };
    },
  );
}

export async function assignImportAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.book"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ appointmentId: z.uuid(), therapistId: optionalUuid, roomId: optionalUuid })
        .safeParse(fields(fd, ["appointmentId", "therapistId", "roomId"]));
      if (!parsed.success || (!parsed.data.therapistId && !parsed.data.roomId)) {
        return invalidInput();
      }
      const d = parsed.data;
      const { error } = await supabase.rpc("spa_assign_import", {
        p_org: ws.organisation.id,
        p_appointment: d.appointmentId,
        p_therapist: d.therapistId,
        p_room: d.roomId,
      });
      if (error) return spaDbError(error);
    },
  );
}

// Booking set-up (spa booking Phase 1) ---------------------------------------------------------

const manage = { namespace: NS, module: MODULE, permissions: ["spa.manage" as const] };

/** Opening hours: up to two sessions a day; a day with no times is closed. */
export async function saveOpeningHoursAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase, t }) => {
    const locationId = z.uuid().safeParse(fd.get("locationId"));
    if (!locationId.success) return invalidInput();
    const rows: { weekday: number; opens: string; closes: string }[] = [];
    for (let day = 1; day <= 7; day++) {
      for (const n of ["", "2"]) {
        const opens = String(fd.get(`opens${n}-${day}`) ?? "").trim();
        const closes = String(fd.get(`closes${n}-${day}`) ?? "").trim();
        if (!opens && !closes) continue;
        const row = hoursRowSchema.safeParse({ weekday: day, opens, closes });
        if (!row.success) return invalidInput();
        rows.push(row.data);
      }
    }
    const { error } = await supabase.rpc("spa_save_opening_hours", {
      p_org: ws.organisation.id,
      p_location: locationId.data,
      p_rows: rows as unknown as Json,
    });
    if (error) return spaDbError(error);
    return { message: t("setup.saved") };
  });
}

export async function saveClosureAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase, t }) => {
    const parsed = closureSchema.safeParse(fields(fd, ["locationId", "date", "reason"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("spa_save_closure", {
      p_org: ws.organisation.id,
      p_location: parsed.data.locationId,
      p_on: parsed.data.date,
      p_reason: parsed.data.reason,
    });
    if (error) return spaDbError(error);
    return { message: t("setup.saved") };
  });
}

export async function deleteClosureAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase }) => {
    const id = z.uuid().safeParse(fd.get("closureId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("spa_delete_closure", {
      p_org: ws.organisation.id,
      p_id: id.data,
    });
    if (error) return spaDbError(error);
  });
}

export async function saveEquipmentAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase }) => {
    const parsed = equipmentSchema.safeParse(
      fields(fd, ["equipmentId", "locationId", "name", "quantity", "archived"]),
    );
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    const { error } = await supabase.rpc("spa_save_equipment", {
      p_org: ws.organisation.id,
      p_id: d.equipmentId,
      p_location: d.locationId,
      p_name: d.name,
      p_quantity: d.quantity,
      p_archived: d.archived,
    });
    if (error) return spaDbError(error);
  });
}

/** Price, VAT, guests, room kinds and shared equipment for one treatment. */
export async function saveTreatmentExtrasAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase, t }) => {
    const parsed = treatmentExtrasSchema.safeParse({
      ...fields(fd, [
        "treatmentId",
        "price",
        "vat",
        "category",
        "description",
        "turnover",
        "guests",
        "needsTherapist",
        "online",
      ]),
      roomKinds: fd.getAll("roomKinds"),
    });
    if (!parsed.success) return invalidInput();
    const equipment = z
      .array(z.object({ equipment_id: z.uuid(), units: z.coerce.number().int().min(1).max(5) }))
      .max(10)
      .safeParse(
        fd
          .getAll("equipmentId")
          .map((id, i) => ({ equipment_id: id, units: fd.getAll("equipmentUnits")[i] ?? "1" }))
          .filter((e) => e.equipment_id !== ""),
      );
    if (!equipment.success) return invalidInput();
    const { treatmentId, ...extras } = parsed.data;
    const { error } = await supabase.rpc("spa_save_treatment_extras", {
      p_org: ws.organisation.id,
      p_treatment: treatmentId,
      p_extras: { ...extras, equipment: equipment.data } as unknown as Json,
    });
    if (error) return spaDbError(error);
    return { message: t("setup.saved") };
  });
}

export async function saveRoomCapacityAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase }) => {
    const parsed = capacitySchema.safeParse(fields(fd, ["roomId", "capacity"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("spa_save_room_capacity", {
      p_org: ws.organisation.id,
      p_room: parsed.data.roomId,
      p_capacity: parsed.data.capacity,
    });
    if (error) return spaDbError(error);
  });
}

export async function saveBookingSettingsAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase, t }) => {
    const parsed = bookingSettingsSchema.safeParse(
      fields(fd, ["locationId", "turnover", "retentionMonths"]),
    );
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("spa_save_booking_settings", {
      p_org: ws.organisation.id,
      p_location: parsed.data.locationId,
      p_turnover: parsed.data.turnover,
      p_retention: parsed.data.retentionMonths,
    });
    if (error) return spaDbError(error);
    return { message: t("setup.saved") };
  });
}

export async function savePackageAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase, t }) => {
    const parsed = packageSchema.safeParse({
      ...fields(fd, [
        "packageId",
        "locationId",
        "name",
        "price",
        "vat",
        "description",
        "inclusions",
        "online",
        "archived",
      ]),
      items: fd.getAll("items").filter((v) => v !== ""),
    });
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    const { error } = await supabase.rpc("spa_save_package", {
      p_org: ws.organisation.id,
      p_id: d.packageId,
      p_location: d.locationId,
      p_payload: {
        name: d.name,
        price_pence: d.price,
        vat_rate_bp: d.vat,
        description: d.description,
        inclusions: d.inclusions,
        online: d.online,
        archived: d.archived,
        items: d.items,
      } as unknown as Json,
    });
    if (error) return spaDbError(error);
    return { message: t("packages.saved") };
  });
}
