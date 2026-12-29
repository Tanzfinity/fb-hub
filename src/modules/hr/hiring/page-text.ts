import { z } from "zod";
import { addDays } from "@/core/time";
import { proofSchema, slugSchema } from "@/core/visitor/schemas";
import { SOURCES, type Pay } from "./shared";

/** The public job page: what a visitor may see and send. Mirrors job_public_* (20270117050200 and 0300). Pure. */
export type JobAdvert = Pay & {
  id: string;
  job: string;
  place: string;
  places: number;
  hours: string;
  about: string;
};
export type PublicJobPage = {
  business: string;
  text: string;
  questions: string[];
  phone: string;
  privacy_url: string;
  months: number;
  demo: boolean;
  vacancies: JobAdvert[];
};
export type ApplicationState = {
  business: string;
  demo: boolean;
  job: string;
  place: string;
  sent_on: string;
  state: "received" | "interview" | "offer" | "hired" | "not_this_time" | "withdrew";
  interview: { on: string; at: string; place: string } | null;
  phone: string | null;
  keep_until: string | null;
  months: number;
};

/** The Edge Function checks the same two things on the bytes themselves. */
export const MAX_FILE_BYTES = 5_242_880;
export const fileProblem = (file: { name: string; size: number; type: string }) =>
  file.size > MAX_FILE_BYTES
    ? ("size" as const)
    : !/\.pdf$/i.test(file.name) || (file.type && file.type !== "application/pdf")
      ? ("type" as const)
      : null;

const applicationSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    email: z.union([z.literal(""), z.string().trim().max(200).pipe(z.email())]),
    phone: z.union([
      z.literal(""),
      z
        .string()
        .trim()
        .regex(/^[0-9+() ]{5,30}$/)
        .refine((v) => v.replace(/\D/g, "").length >= 7),
    ]),
    rightToWork: z.enum(["yes", "no"]),
    startOn: z.union([z.literal(""), z.iso.date()]),
    source: z.enum(SOURCES),
    sourceName: z.string().trim().max(80),
    keep: z.boolean(),
    answers: z.array(z.string().max(1000)).max(5),
  })
  .refine((v) => v.email || v.phone, { path: ["email"] });
export type ApplicationValues = z.input<typeof applicationSchema>;
export type ApplicationField = Exclude<keyof ApplicationValues, "keep" | "answers">;

export const applySchema = z.intersection(
  applicationSchema,
  z.object({
    slug: slugSchema,
    vacancy: z.uuid(),
    questions: z.array(z.string().max(200)).max(5),
    months: z.number().int().min(1).max(24),
    file: z.boolean(),
    ...proofSchema.shape,
  }),
);
/** The private part of the link: 32 random bytes. */
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** Which fields need another look, in the order they are on the form. */
export function applicationErrors(
  values: { [K in keyof ApplicationValues]: ApplicationValues[K] | "" },
  today: string,
): ApplicationField[] {
  const parsed = applicationSchema.safeParse(values);
  const bad = new Set(parsed.success ? [] : parsed.error.issues.map((i) => String(i.path[0])));
  if (values.startOn && (values.startOn < today || values.startOn > addDays(today, 366)))
    bad.add("startOn");
  if (!values.email && !values.phone) bad.add("email");
  return (
    ["name", "email", "phone", "rightToWork", "startOn", "source", "sourceName"] as const
  ).filter((k) => bad.has(k));
}

export type ApplyError = "busy" | "closed" | "changed" | "check" | "invalid" | "generic";
/** The database's error codes in the words the screen uses. */
export function applyErrorFrom(error: { code?: string; message?: string }): ApplyError {
  switch (error.code) {
    case "JB404":
      return "closed";
    case "JB409":
      return "changed";
    case "JB429":
      return "busy";
    case "22023":
      return error.message?.includes("form check") ? "check" : "invalid";
    default:
      return "generic";
  }
}
