import { z } from "zod";
import { LICENCE_STATUSES, LICENCE_TYPES } from "./licences";
import { CONTROL_KINDS } from "./schemas";

export const LICENCE_BUCKET = "regulatory-licences";
export const LICENCE_MAX_BYTES = 10 * 1024 * 1024;
/** The bucket's own allow-list. SVG is never accepted: it can carry script. */
export const LICENCE_FILE_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

const uuid = z.string().uuid();
const optionalUuid = z
  .union([uuid, z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : null));
const optionalDate = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

export const licenceSchema = z
  .object({
    id: optionalUuid,
    locationId: optionalUuid,
    type: z.enum(LICENCE_TYPES),
    reference: optionalText(120),
    issuingAuthority: optionalText(200),
    holderMembershipId: optionalUuid,
    holderName: optionalText(200),
    grantedOn: optionalDate,
    expiresOn: optionalDate,
    nextDateOn: optionalDate,
    nextDateKind: z
      .union([z.enum(["fee", "renewal"]), z.literal("")])
      .optional()
      .transform((v) => (v ? v : null)),
    status: z.enum(LICENCE_STATUSES).default("active"),
    itemIds: z.array(uuid).max(20).default([]),
    notes: optionalText(2000),
  })
  .refine((l) => !l.nextDateOn || l.nextDateKind !== null, { path: ["nextDateKind"] })
  .refine((l) => !l.grantedOn || !l.expiresOn || l.expiresOn >= l.grantedOn, { path: ["order"] });

/** The message for what is wrong (licences.errors), or null when only "not valid" can be said. */
export function licenceProblem(
  error: z.ZodError,
): "dates" | "order" | "nextDateKind" | "notes" | null {
  const wrong = new Set(error.issues.map((i) => i.path[0]));
  if (["grantedOn", "expiresOn", "nextDateOn"].some((f) => wrong.has(f))) return "dates";
  for (const f of ["order", "nextDateKind", "notes"] as const) if (wrong.has(f)) return f;
  return null;
}

export const conditionSchema = z.object({
  id: optionalUuid,
  licenceId: uuid,
  number: optionalText(40),
  text: z.string().trim().min(1).max(4000),
  obligationId: optionalUuid,
});

export const conditionLinkSchema = z.object({
  conditionId: uuid,
  kind: z.enum(CONTROL_KINDS),
  refId: uuid,
  on: z.boolean(),
});

export type FileCheck = { ok: true; ext: string } | { ok: false; reason: "type" | "size" };

/** A scanned copy: PDF, JPEG or PNG, not empty, at most 10 MB. Checked in the browser and again on save. */
export function checkLicenceFile(file: { type: string; size: number }): FileCheck {
  const ext = LICENCE_FILE_TYPES[file.type];
  if (!ext) return { ok: false, reason: "type" };
  if (file.size <= 0 || file.size > LICENCE_MAX_BYTES) return { ok: false, reason: "size" };
  return { ok: true, ext };
}

/** The copy's storage path must be <org>/<licence>/<one file name> (the database checks it too). */
export function licenceCopyPath(path: string, orgId: string, licenceId: string): boolean {
  const prefix = `${orgId}/${licenceId}/`;
  if (!path.startsWith(prefix)) return false;
  const name = path.slice(prefix.length);
  return /^[A-Za-z0-9._-]{1,120}$/.test(name) && !name.includes("..");
}
