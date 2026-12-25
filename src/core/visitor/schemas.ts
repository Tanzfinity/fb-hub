import { z } from "zod";

export const slugSchema = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/);

/** Who is asking. The same rules as the database, so a mistake is shown beside its field. */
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

/** The answered form check that goes with every request. */
export const proofSchema = z.object({
  challenge: z.string().max(100),
  signature: z.string().max(100),
  solution: z.string().regex(/^[0-9]{1,12}$/),
});

// The set-up forms --------------------------------------------------------------------
export const checkbox = z.preprocess((v) => v === "on" || v === "1" || v === "true", z.boolean());
export const typed = (max: number) =>
  z.preprocess((v) => (typeof v === "string" ? v.trim() : ""), z.string().max(max));
export const pageName = typed(48).pipe(
  z
    .string()
    .toLowerCase()
    .regex(/^(?:[a-z0-9][a-z0-9-]{1,46}[a-z0-9])?$/),
);
export const shownPhone = typed(30).pipe(z.string().regex(/^(?:[0-9+() ]{5,30})?$/));
export const privacyLink = typed(300).pipe(
  z.string().regex(/^(?:https:\/\/[^\s/?#@]+\.[^\s@]+)?$/),
);
/** The look: the business's own button colour (when ticked) and light or dark. */
export const lookFields = {
  useAccent: checkbox,
  accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  theme: z.enum(["light", "dark"]),
};
