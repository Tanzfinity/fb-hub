import { z } from "zod";
import type { OnlineError } from "./types";

export const slugSchema = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/);
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const key = z.string().regex(/^[tp]:[0-9a-f-]{36}$/);
const party = z.number().int().min(1).max(4);

export const timesSchema = z.object({
  slug: slugSchema,
  key,
  party,
  on: z.iso.date(),
});

export const quoteSchema = timesSchema.omit({ on: true });

/** The same rules as spa_public_request, so a mistake is shown beside its field. */
export const guestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z
    .string()
    .trim()
    .max(254)
    .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+() ]{5,30}$/)
    .refine((v) => v.replace(/\D/g, "").length >= 7),
});

export const requestSchema = guestSchema.extend({
  slug: slugSchema,
  key,
  party,
  startsAt: z.iso.datetime({ offset: true }),
  totalPence: z.number().int().positive(),
  /** What the guest ticked, sent back exactly as shown; missing when no card is asked for. */
  agreedPence: z.number().int().positive().optional(),
  agreedTerms: z.string().max(1200).optional(),
  challenge: z.string().max(100),
  signature: z.string().max(100),
  solution: z.string().regex(/^[0-9]{1,12}$/),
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
