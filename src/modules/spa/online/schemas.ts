import { z } from "zod";
import { guestSchema, proofSchema, slugSchema } from "@/core/visitor/schemas";
import type { OnlineError } from "./types";

export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const key = z.string().regex(/^[tp]:[0-9a-f-]{36}$/);
const party = z.number().int().min(1).max(4);

export const timesSchema = z.object({
  slug: slugSchema,
  key,
  party,
  on: z.iso.date(),
});

export const requestSchema = guestSchema.extend({
  slug: slugSchema,
  key,
  party,
  startsAt: z.iso.datetime({ offset: true }),
  totalPence: z.number().int().positive(),
  ...proofSchema.shape,
});

export type GuestField = "name" | "email" | "phone";

/** Which of the guest's details need another look. */
export function guestErrors(guest: Record<GuestField, string>): GuestField[] {
  const parsed = guestSchema.safeParse(guest);
  if (parsed.success) return [];
  return [...new Set(parsed.error.issues.map((i) => i.path[0] as GuestField))];
}

/** The database's error codes in the words the screen uses. */
export function errorFrom(error: { code?: string; message?: string }): OnlineError {
  switch (error.code) {
    case "SP404":
      return "closed";
    case "SP409":
      return "price";
    case "SP410":
      return "gone";
    case "SP429":
      return "busy";
    case "22023":
      return error.message?.includes("form check") ? "check" : "invalid";
    default:
      return "generic";
  }
}
