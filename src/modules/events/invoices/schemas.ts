import { z } from "zod";
import { checkbox, typed } from "@/core/visitor/schemas";
import { MAX_LINES, MAX_PRICE_PENCE } from "../documents/draft";
import { INVOICE_KINDS, PAYMENT_METHODS } from "./types";

/** The same limits as the database functions, which check everything again. */
const text = (max: number) => z.string().trim().max(max).nullable();
const day = z.iso.date().nullable();
export const invoiceKindSchema = z.enum(INVOICE_KINDS);
export const invoiceDraftSchema = z.object({
  client_name: text(120),
  client_company: text(120),
  client_address: text(400),
  reference: text(60),
  supply_on: day,
  due_on: day,
  notes: text(2000),
  credits: z.uuid().nullable(),
  lines: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        note: text(300),
        quantity: z.number().int().min(1).max(10_000),
        price_pence: z.number().int().min(-MAX_PRICE_PENCE).max(MAX_PRICE_PENCE),
        // -1: nobody has chosen a rate yet
        vat_bp: z.number().int().min(-1).max(10_000).nullable(),
      }),
    )
    .max(MAX_LINES),
});

const compact = (max: number) => typed(max).transform((v) => v.replace(/\s/g, "").toUpperCase());
/** The name of each field is also the name of its message. */
export const invoiceSettingsSchema = z
  .object({
    locationId: z.uuid(),
    legalName: typed(160).pipe(z.string().min(1)),
    address: typed(400).pipe(z.string().min(1)),
    phone: typed(30).pipe(z.string().regex(/^[0-9+() ]{5,30}$/)),
    email: typed(200).pipe(z.union([z.literal(""), z.email()])),
    companyNumber: compact(20).pipe(z.string().regex(/^([A-Z0-9]{6,10})?$/)),
    vatNumber: compact(20).pipe(z.string().regex(/^((GB|XI)?(\d{9}|\d{12}))?$/)),
    paymentDays: z.coerce.number().int().min(0).max(120),
    paymentNote: typed(500),
    bankName: typed(120),
    sortCode: typed(12)
      .transform((v) => v.replace(/[\s-]/g, ""))
      .pipe(z.string().regex(/^(\d{6})?$/)),
    accountNumber: compact(12).pipe(z.string().regex(/^(\d{8})?$/)),
    prefix: compact(12).pipe(z.string().regex(/^[A-Z0-9]{1,6}$/)),
    firstNumber: z.coerce.number().int().min(1).max(900_000),
  })
  .refine(
    (d) =>
      Boolean(d.bankName) === Boolean(d.sortCode) &&
      Boolean(d.sortCode) === Boolean(d.accountNumber),
    { path: ["bank"] },
  );
export const SETTINGS_FIELDS = [
  "legalName",
  "address",
  "phone",
  "email",
  "companyNumber",
  "vatNumber",
  "paymentDays",
  "bankName",
  "sortCode",
  "accountNumber",
  "prefix",
  "firstNumber",
  "bank",
] as const;

export const keepSchema = z.object({
  invoiceId: z.uuid(),
  amount: typed(20),
  keptOn: z.iso.date(),
  /** What was left to answer for on the page when it was opened. */
  seen: z.coerce.number().int(),
});

export const paymentSchema = z.object({
  invoiceId: z.uuid(),
  amount: typed(20),
  paidOn: z.iso.date(),
  method: z.enum(PAYMENT_METHODS),
  reference: typed(100),
  refund: checkbox,
  over: checkbox,
  /** What was owed on the page when it was opened. */
  seen: z.coerce.number().int(),
});
