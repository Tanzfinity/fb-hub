// Spa & Wellness: form validation shared by the server actions and their tests.
import { z } from "zod";

const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || v === null || (typeof v === "string" && v.trim() === "")
    ? null
    : v;
const optionalText = (max: number) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable());
const optionalUuid = z.preprocess(emptyToNull, z.uuid().nullable());
const checkbox = z.preprocess((v) => v === "on" || v === "1" || v === "true", z.boolean());

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  });
export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const moveSchema = z.object({
  appointmentId: z.uuid(),
  therapistId: z.uuid(),
  roomId: z.uuid(),
  date: dateSchema,
  start: timeSchema,
  /** Where the page showed the booking: it is not moved if a colleague has moved it since. */
  seenStartsAt: z.iso.datetime({ offset: true }),
  seenTherapistId: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  seenRoomId: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
});

export const STATUSES = ["booked", "checked_in", "completed", "cancelled", "no_show"] as const;
export const statusSchema = z.object({
  appointmentId: z.uuid(),
  status: z.enum(STATUSES),
  seen: z.enum(STATUSES),
});

export const consentSchema = z.object({
  appointmentId: z.uuid(),
  given: z.enum(["1", "0"]).transform((v) => v === "1"),
});

export const roomSchema = z.object({
  roomId: optionalUuid,
  locationId: z.uuid(),
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["treatment", "nail_bar", "thermal", "other"]),
});

export const treatmentSchema = z.object({
  name: z.string().trim().min(1).max(80),
  minutes: z.coerce.number().int().min(5).max(480),
  needsConsultation: checkbox,
  code: optionalText(40),
});

export const settingsSchema = z.object({
  locationId: z.uuid(),
  departmentId: z.uuid(),
  idleMinutes: z.coerce.number().int().min(1).max(60),
});

export const consultationsSchema = z.object({
  enabled: z.enum(["1", "0"]).transform((v) => v === "1"),
  retentionMonths: z.coerce.number().int().min(1).max(120),
  dpiaSignedOff: checkbox,
});

export const DECISIONS = ["go_ahead", "go_ahead_with_changes", "do_not_treat"] as const;
export const consultDecideSchema = z.object({
  decision: z.enum(DECISIONS),
  note: z.string().max(1000),
});

export type ConsultQuestion = { id: string; text: string; type: "yes_no" | "text" };

/**
 * The consultation questions from a text box: one per line; a line ending "(yes/no)" is a
 * yes/no question (the marker is removed), anything else takes a written answer.
 */
export function questionsFromText(text: string): ConsultQuestion[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((l, i) => {
      const yesNo = /\(yes\/no\)$/i.test(l);
      return {
        id: `q${i + 1}`,
        text: (yesNo ? l.replace(/\(yes\/no\)$/i, "") : l).trim(),
        type: yesNo ? ("yes_no" as const) : ("text" as const),
      };
    });
}

/** The text-box form of saved questions, for editing. */
export function questionsToText(questions: ConsultQuestion[]): string {
  return questions.map((q) => (q.type === "yes_no" ? `${q.text} (yes/no)` : q.text)).join("\n");
}

// Spa booking Phase 1 set-up ------------------------------------------------------------------

/** "£75.50" or "75.5" → 7550 pence (0 to £10,000). */
export const penceSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/^£/, "").replace(/,/g, ""))
  .pipe(z.string().regex(/^\d{1,5}(\.\d{1,2})?$/))
  .transform((v) => Math.round(Number(v) * 100))
  .pipe(z.number().int().min(0).max(1_000_000));

/** VAT as a percentage, "20" → 2000 basis points. */
export const vatSchema = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,2})?$/)
  .transform((v) => Math.round(Number(v) * 100))
  .pipe(z.number().int().min(0).max(10_000));

export const hoursRowSchema = z
  .object({
    weekday: z.coerce.number().int().min(1).max(7),
    opens: timeSchema,
    closes: timeSchema,
  })
  .refine((r) => r.closes > r.opens, { path: ["closes"] });

export const ROOM_KINDS = ["treatment", "nail_bar", "thermal", "other"] as const;

export const treatmentExtrasSchema = z
  .object({
    treatmentId: z.uuid(),
    price: penceSchema,
    vat: vatSchema,
    category: optionalText(40),
    description: optionalText(500),
    turnover: z.preprocess(emptyToNull, z.coerce.number().int().min(0).max(60).nullable()),
    guests: z.coerce.number().int().min(1).max(2),
    needsTherapist: checkbox,
    online: checkbox,
    roomKinds: z.array(z.enum(ROOM_KINDS)).default([]),
  })
  .refine((t) => t.guests === 1 || t.needsTherapist, { path: ["needsTherapist"] })
  .transform((t) => ({
    treatmentId: t.treatmentId,
    price_pence: t.price,
    vat_rate_bp: t.vat,
    category: t.category,
    description: t.description,
    turnover_minutes: t.turnover,
    guests: t.guests,
    needs_therapist: t.needsTherapist,
    online: t.online,
    room_kinds: t.roomKinds,
  }));

export const closureSchema = z.object({
  locationId: z.uuid(),
  date: dateSchema,
  reason: optionalText(80),
});

export const equipmentSchema = z.object({
  equipmentId: optionalUuid,
  locationId: z.uuid(),
  name: z.string().trim().min(1).max(60),
  quantity: z.coerce.number().int().min(1).max(50),
  archived: checkbox,
});

export const capacitySchema = z.object({
  roomId: z.uuid(),
  capacity: z.coerce.number().int().min(1).max(20),
});

export const bookingSettingsSchema = z.object({
  locationId: z.uuid(),
  turnover: z.coerce.number().int().min(0).max(60),
  retentionMonths: z.coerce.number().int().min(1).max(84),
});

export const packageSchema = z.object({
  packageId: optionalUuid,
  locationId: z.uuid(),
  name: z.string().trim().min(1).max(80),
  price: penceSchema,
  vat: vatSchema,
  description: optionalText(500),
  inclusions: optionalText(500),
  online: checkbox,
  archived: checkbox,
  items: z.array(z.uuid()).min(1).max(10),
});
