import { z } from "zod";
import { checkbox, privacyLink, proofSchema, shownPhone, typed } from "@/core/visitor/schemas";
import { SHEET_SECTIONS } from "../constants";
import { MAX_LINES, MAX_PAYMENTS, MAX_PRICE_PENCE } from "./draft";
import { DOCUMENT_KINDS } from "./types";

/** The same limits as private.ev_document_clean, which checks everything again. */
const text = (max: number) => z.string().trim().max(max).nullable();
const day = z.iso.date();
const vat = z.number().int().min(0).max(10_000).nullable();
export const draftContentSchema = z.object({
  client_name: text(120),
  client_company: text(120),
  client_address: text(400),
  guests: z.number().int().min(1).max(10_000),
  minimum: z.number().int().min(1).max(10_000).nullable(),
  valid_until: day.nullable(),
  notes: text(3000),
  deposit_pence: z.number().int().min(0).max(100_000_000).nullable(),
  deposit_due_on: day.nullable(),
  payments: z
    .array(z.object({ due_on: day, amount_pence: z.number().int().min(1).max(100_000_000) }))
    .max(MAX_PAYMENTS),
  lines: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        note: text(300),
        section: z.enum(SHEET_SECTIONS),
        per_person: z.boolean(),
        quantity: z.number().int().min(1).max(10_000).nullable(),
        price_pence: z.number().int().min(-MAX_PRICE_PENCE).max(MAX_PRICE_PENCE),
        vat_bp: vat,
      }),
    )
    .max(MAX_LINES),
});
export const kindSchema = z.enum(DOCUMENT_KINDS);

export const sellerSchema = z.object({
  locationId: z.uuid(),
  name: typed(120).pipe(z.string().min(1)),
  address: typed(400).pipe(z.string().min(1)),
  phone: shownPhone.pipe(z.string().min(1)),
  email: typed(200).pipe(z.union([z.literal(""), z.email()])),
  privacyUrl: privacyLink,
  vatRegistered: checkbox,
  showExVat: checkbox,
});
export const priceSchema = z.object({
  locationId: z.uuid(),
  itemId: z.preprocess((v) => v || null, z.uuid().nullable()),
  name: typed(120).pipe(z.string().min(1)),
  note: typed(300),
  section: z.enum(SHEET_SECTIONS),
  perPerson: z.enum(["1", "0"]).transform((v) => v === "1"),
  price: typed(20),
  vat: z.string().regex(/^\d{0,5}$/),
});
export const termsSchema = z
  .array(
    z.object({
      heading: z.string().trim().min(1).max(120),
      text: z.string().trim().min(1).max(5000),
    }),
  )
  .min(1)
  .max(20);

/** The private part of an organiser's link. */
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const fullName = z.string().trim().min(2).max(120);
export const acceptSchema = proofSchema.extend({ token: tokenSchema, name: fullName });
