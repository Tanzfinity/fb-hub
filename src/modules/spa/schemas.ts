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

export const bookSchema = z.object({
  locationId: z.uuid(),
  treatmentId: z.uuid(),
  therapistId: z.uuid(),
  roomId: z.uuid(),
  date: dateSchema,
  start: timeSchema,
  guestName: z.string().trim().min(1).max(80),
  stayRef: optionalText(20),
});

export const moveSchema = z.object({
  appointmentId: z.uuid(),
  therapistId: z.uuid(),
  roomId: z.uuid(),
  date: dateSchema,
  start: timeSchema,
});

export const STATUSES = ["booked", "checked_in", "completed", "cancelled", "no_show"] as const;
export const statusSchema = z.object({ appointmentId: z.uuid(), status: z.enum(STATUSES) });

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
