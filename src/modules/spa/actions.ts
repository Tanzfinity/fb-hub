"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { spaAppointments } from "@/core/integrations/fixtures/mock-data";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { poundsToPence } from "@/core/money";
import { londonLocalToIso, londonToday } from "@/core/time";
import type { Json } from "@/lib/supabase/database.types";
import {
  BookingFormError,
  bookingFormFromData,
  bookingWord,
  buildBookingPayload,
  type BOOKING_STATUSES,
} from "./booking";
import { seenRows } from "./diary-schemas";
import { toImportRows } from "./import";
import { priceWasSchema, voucherPrice } from "./voucher-price";
import {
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
const SPA_CODES = new Set(["22023", "23P01", "55000", "P0002", "SP409"]);
async function spaDbError(error: PostgrestError): Promise<never> {
  // A colleague changed it since this page was opened: show what it is now beside the message.
  if (error.code === "SP409") refresh();
  if (SPA_CODES.has(error.code)) throw new ActionError(error.message);
  return throwDbError(error);
}

/** A London wall-clock date and time as a UTC instant (the schemas have checked the format). */
function startsAt(date: string, start: string): string {
  return londonLocalToIso(`${date}T${start}`) ?? `${date}T${start}:00Z`;
}

// Diary ---------------------------------------------------------------------------------------

export async function moveAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["spa.book"] },
    async ({ ws, supabase, t }) => {
      const parsed = moveSchema.safeParse(
        fields(fd, [
          "appointmentId",
          "therapistId",
          "roomId",
          "date",
          "start",
          "seenStartsAt",
          "seenTherapistId",
          "seenRoomId",
        ]),
      );
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("spa_move", {
        p_org: ws.organisation.id,
        p_appointment: d.appointmentId,
        p_therapist: d.therapistId,
        p_room: d.roomId,
        p_starts_at: startsAt(d.date, d.start),
        p_seen: seenRows([
          {
            id: d.appointmentId,
            startsAt: d.seenStartsAt,
            therapistId: d.seenTherapistId,
            roomId: d.seenRoomId,
          },
        ]),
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
      const parsed = statusSchema.safeParse(fields(fd, ["appointmentId", "status", "seen"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("spa_set_status", {
        p_org: ws.organisation.id,
        p_appointment: parsed.data.appointmentId,
        p_status: parsed.data.status,
        p_seen: parsed.data.seen,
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
        .object({
          locationId: z.uuid(),
          membershipId: z.uuid(),
          treatments: z.array(z.uuid()).max(200),
        })
        .safeParse({
          locationId: fd.get("locationId"),
          membershipId: fd.get("membershipId"),
          treatments: fd.getAll("treatments"),
        });
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("spa_set_therapist_treatments", {
        p_org: ws.organisation.id,
        p_membership: parsed.data.membershipId,
        p_treatments: parsed.data.treatments,
        p_location: parsed.data.locationId,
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
          .map((id, i) => ({ equipment_id: id, units: fd.getAll("equipmentUnits")[i] || "1" }))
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

// Bookings (spa booking Phase 1) ---------------------------------------------------------------

const book = { namespace: NS, module: MODULE, permissions: ["spa.book" as const] };

/** Books a whole booking (guests, treatments or a package, payment, voucher) in one call. */
export async function bookBookingAction(_: ActionResult, fd: FormData) {
  return runAction(fd, book, async ({ ws, supabase, t }) => {
    const locationId = z.uuid().safeParse(fd.get("locationId"));
    if (!locationId.success) return invalidInput();
    let payload;
    try {
      payload = buildBookingPayload(bookingFormFromData(fd));
    } catch (e) {
      if (e instanceof BookingFormError) {
        throw new ActionError(t(`bookings.errors.${e.key}`, { line: e.line ?? 0 }));
      }
      throw e;
    }
    const { data, error } = await supabase.rpc("spa_book_booking", {
      p_org: ws.organisation.id,
      p_location: locationId.data,
      p_payload: payload as unknown as Json,
    });
    if (error) return spaDbError(error);
    const ref = String((data as { ref?: string } | null)?.ref ?? "");
    return { message: t("bookings.booked", { ref }), data: { ref } };
  });
}

const BOOKING_CHANGES = ["confirmed", "checked_in", "completed", "cancelled", "no_show"] as const;

export async function setBookingStatusAction(_: ActionResult, fd: FormData) {
  return runAction(fd, book, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        bookingId: z.uuid(),
        status: z.enum(BOOKING_CHANGES),
        seenArrived: z.coerce.number().int().min(0),
      })
      .safeParse(fields(fd, ["bookingId", "status", "seenArrived"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("spa_set_booking_status", {
      p_org: ws.organisation.id,
      p_booking: parsed.data.bookingId,
      p_status: parsed.data.status,
      p_seen_arrived: parsed.data.seenArrived,
    });
    if (error) return spaDbError(error);
    return { message: t(`bookings.changed.${parsed.data.status}`) };
  });
}

/** Records that a completed room charge has been posted to the guest's room by hand. */
export async function markPostedAction(_: ActionResult, fd: FormData) {
  return runAction(fd, book, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("bookingId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("spa_mark_posted", {
      p_org: ws.organisation.id,
      p_booking: id.data,
    });
    if (error) return spaDbError(error);
    return { message: t("bookings.posted") };
  });
}

/** Gives a no-show's voucher value back (spa.manage; logged in the voucher's history). */
export async function restoreVoucherAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("bookingId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("spa_restore_voucher", {
      p_org: ws.organisation.id,
      p_booking: id.data,
    });
    if (error) return spaDbError(error);
    return { message: t("vouchers.restored") };
  });
}

/** A guest's access request: the booking's guest details as JSON (spa.manage; logged in SQL). */
export async function exportBookingAction(_: ActionResult, fd: FormData) {
  return runAction(fd, { ...manage, revalidate: false }, async ({ ws, supabase }) => {
    const id = z.uuid().safeParse(fd.get("bookingId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase.rpc("spa_booking_export", {
      p_org: ws.organisation.id,
      p_booking: id.data,
    });
    if (error) return spaDbError(error);
    // The function gives the header's own status, whose "confirmed" only means live. The guest's
    // copy uses the words staff see.
    const copy = data as { status: (typeof BOOKING_STATUSES)[number]; confirmed_at: string | null };
    return { message: "", data: { ...copy, status: bookingWord(copy) } };
  });
}

/** A guest's erasure request: blanks the guest's details now (spa.manage; logged in SQL). */
export async function eraseBookingAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({ bookingId: z.uuid(), confirm: z.literal("on") })
      .safeParse(fields(fd, ["bookingId", "confirm"]));
    if (!parsed.success) throw new ActionError(t("bookings.eraseConfirmNeeded"));
    const { error } = await supabase.rpc("spa_booking_erase", {
      p_org: ws.organisation.id,
      p_booking: parsed.data.bookingId,
    });
    if (error) return spaDbError(error);
    return { message: t("bookings.erased") };
  });
}

// Consultation export and erase (spa.consult + two-step sign-in, checked again in SQL) ----------

const consult = { namespace: NS, module: MODULE, permissions: ["spa.consult" as const] };

export async function exportConsultationAction(_: ActionResult, fd: FormData) {
  return runAction(fd, { ...consult, revalidate: false }, async ({ ws, supabase }) => {
    const id = z.uuid().safeParse(fd.get("appointmentId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase.rpc("spa_consult_export", {
      p_org: ws.organisation.id,
      p_appointment: id.data,
    });
    if (error) return spaDbError(error);
    return { message: "", data };
  });
}

export async function eraseConsultationAction(_: ActionResult, fd: FormData) {
  return runAction(fd, consult, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({ appointmentId: z.uuid(), confirm: z.literal("on") })
      .safeParse(fields(fd, ["appointmentId", "confirm"]));
    if (!parsed.success) throw new ActionError(t("consult.eraseConfirmNeeded"));
    const { error } = await supabase.rpc("spa_consult_erase", {
      p_org: ws.organisation.id,
      p_appointment: parsed.data.appointmentId,
    });
    if (error) return spaDbError(error);
    return { message: t("consult.erased") };
  });
}

// Vouchers (issue and void: spa.manage) --------------------------------------------------------

export async function issueVoucherAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        locationId: optionalUuid,
        kind: z.enum(["value", "treatment"]),
        value: z.preprocess(emptyToNull, z.string().max(12).nullable()),
        treatmentId: optionalUuid,
        expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        buyerName: z.preprocess(emptyToNull, z.string().trim().max(80).nullable()),
        purpose: z.enum(["single", "multi"]),
      })
      .safeParse(
        fields(fd, [
          "locationId",
          "kind",
          "value",
          "treatmentId",
          "expiresOn",
          "buyerName",
          "purpose",
        ]),
      );
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    const value = d.kind === "value" ? poundsToPence(d.value ?? "") : null;
    if (d.kind === "value" && value === null) throw new ActionError(t("vouchers.valueNeeded"));
    if (d.kind === "treatment" && !d.treatmentId) {
      throw new ActionError(t("vouchers.treatmentNeeded"));
    }
    const price = voucherPrice(Object.fromEntries(fd), ws.enabledModules.has("finance"));
    if (!price) throw new ActionError(t("vouchers.paid.needed"));
    const { data, error } = await supabase.rpc("spa_issue_voucher", {
      p_org: ws.organisation.id,
      p_payload: {
        location_id: d.locationId,
        kind: d.kind,
        value_pence: value,
        treatment_id: d.kind === "treatment" ? d.treatmentId : null,
        expires_on: d.expiresOn,
        buyer_name: d.buyerName,
        purpose: d.purpose,
        ...price,
      } as unknown as Json,
    });
    if (error) return spaDbError(error);
    const code = String((data as { code?: string } | null)?.code ?? "");
    return { message: t("vouchers.issued", { code }), value: code };
  });
}

/** Records what was paid for a voucher that was issued without it, or puts it right. Only asked with Finance. */
export async function setVoucherPriceAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase, t }) => {
    if (!ws.enabledModules.has("finance")) return invalidInput();
    const id = z.uuid().safeParse(fd.get("voucherId"));
    const was = priceWasSchema.safeParse(fd.get("was"));
    if (!id.success || !was.success) return invalidInput();
    const price = voucherPrice(Object.fromEntries(fd), true);
    if (!price) throw new ActionError(t("vouchers.paid.needed"));
    const { error } = await supabase.rpc("spa_set_voucher_price", {
      p_org: ws.organisation.id,
      p_id: id.data,
      p_price: price as unknown as Json,
      p_was: was.data as unknown as Json,
    });
    if (error) return spaDbError(error);
    return { message: t("vouchers.paid.recorded") };
  });
}

export async function voidVoucherAction(_: ActionResult, fd: FormData) {
  return runAction(fd, manage, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({ voucherId: z.uuid(), reason: z.string().trim().min(1).max(200) })
      .safeParse(fields(fd, ["voucherId", "reason"]));
    if (!parsed.success) throw new ActionError(t("vouchers.reasonNeeded"));
    const { error } = await supabase.rpc("spa_void_voucher", {
      p_org: ws.organisation.id,
      p_id: parsed.data.voucherId,
      p_reason: parsed.data.reason,
    });
    if (error) return spaDbError(error);
    return { message: t("vouchers.voided") };
  });
}

// Waitlist (spa.book) --------------------------------------------------------------------------

export async function saveWaitlistAction(_: ActionResult, fd: FormData) {
  return runAction(fd, book, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        waitlistId: optionalUuid,
        locationId: optionalUuid,
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        item: z.preprocess(
          emptyToNull,
          z
            .string()
            .regex(/^[tp]:[0-9a-f-]{36}$/i)
            .nullable(),
        ),
        earliest: z.preprocess(
          emptyToNull,
          z
            .string()
            .regex(/^\d{2}:\d{2}$/)
            .nullable(),
        ),
        latest: z.preprocess(
          emptyToNull,
          z
            .string()
            .regex(/^\d{2}:\d{2}$/)
            .nullable(),
        ),
        guestName: z.string().trim().min(1).max(80),
        guestEmail: z.preprocess(emptyToNull, z.string().trim().max(254).nullable()),
        guestPhone: z.preprocess(emptyToNull, z.string().trim().max(30).nullable()),
        notes: z.preprocess(emptyToNull, z.string().max(500).nullable()),
      })
      .safeParse(
        fields(fd, [
          "waitlistId",
          "locationId",
          "date",
          "item",
          "earliest",
          "latest",
          "guestName",
          "guestEmail",
          "guestPhone",
          "notes",
        ]),
      );
    if (!parsed.success || (!parsed.data.waitlistId && !parsed.data.locationId)) {
      return invalidInput();
    }
    const d = parsed.data;
    const { error } = await supabase.rpc("spa_save_waitlist", {
      p_org: ws.organisation.id,
      p_id: d.waitlistId,
      p_location: d.locationId,
      p_payload: {
        on_date: d.date,
        treatment_id: d.item?.startsWith("t:") ? d.item.slice(2) : null,
        package_id: d.item?.startsWith("p:") ? d.item.slice(2) : null,
        earliest: d.earliest,
        latest: d.latest,
        guest_name: d.guestName,
        guest_email: d.guestEmail,
        guest_phone: d.guestPhone,
        notes: d.notes,
      } as unknown as Json,
    });
    if (error) return spaDbError(error);
    return { message: t("waitlist.saved") };
  });
}

export async function setWaitlistStatusAction(_: ActionResult, fd: FormData) {
  return runAction(fd, book, async ({ ws, supabase }) => {
    const parsed = z
      .object({ waitlistId: z.uuid(), status: z.enum(["open", "offered", "booked", "closed"]) })
      .safeParse(fields(fd, ["waitlistId", "status"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("spa_set_waitlist_status", {
      p_org: ws.organisation.id,
      p_id: parsed.data.waitlistId,
      p_status: parsed.data.status,
    });
    if (error) return spaDbError(error);
  });
}

/** Looks a voucher up by code for the desk (spa.book). By form post, so codes stay out of URLs. */
export async function lookupVoucherAction(_: ActionResult, fd: FormData) {
  return runAction(fd, { ...book, revalidate: false }, async ({ ws, supabase }) => {
    const code = z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9 -]{1,20}$/)
      .safeParse(fd.get("code"));
    if (!code.success) return invalidInput();
    const { data, error } = await supabase.rpc("spa_voucher_lookup", {
      p_org: ws.organisation.id,
      p_code: code.data,
    });
    if (error) return spaDbError(error);
    return { message: "", data };
  });
}
