import { z } from "zod";
import { PAY_TYPES } from "./close";
import { OTHER_KINDS, STREAMS } from "./day-close";
import { parsePounds, parseRefund } from "./money";
import { blank, day, optional, pounds } from "./schemas";

/** The forms of one day. Each failure carries the name of a message under `finance.errors`. The database checks everything again. */

const location = z.uuid("property");
const at = { location, day: day("day"), version: z.coerce.number().int().min(0) };
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const reason = z.preprocess(blank, z.string("dayReason").min(2, "dayReason").max(300, "dayReason"));

/**
 * One part of the day at a time: only what that form asked is sent, so an amount is never written over by a page that did not
 * show it. The names of the boxes say what they are: net_rooms, cash_<till>, event_<payment>.
 */
export const daySchema = z
  .looseObject({ ...at, what: z.enum(["sales", "other", "reports", "reasons", "unused"]) })
  .transform((v, ctx) => {
    const fields = v as Record<string, unknown>;
    const amount = (name: string, refunds = false) => {
      const typed = typeof fields[name] === "string" ? (fields[name] as string) : "";
      const read = refunds ? parseRefund(typed) : parsePounds(typed);
      if (read.ok) return read.pence;
      ctx.addIssue({ code: "custom", message: "dayAmount" });
      return null;
    };
    const words = (name: string) => {
      const typed = blank(fields[name]);
      if (typed === null) return null;
      const read = reason.safeParse(typed);
      if (!read.success) ctx.addIssue({ code: "custom", message: "dayReason" });
      return read.data ?? null;
    };
    const ids = (name: string) =>
      Object.keys(fields).flatMap((k) => new RegExp(`^${name}_(${UUID})$`).exec(k)?.[1] ?? []);

    const payload = (): Record<string, unknown> => {
      switch (v.what) {
        case "sales":
          return {
            sales: Object.fromEntries(
              STREAMS.flatMap((stream) => {
                const boxes = (["net", "vat", "food", "drink"] as const)
                  .filter((b) => `${b}_${stream}` in fields)
                  .map((b) => [`${b}_pence`, amount(`${b}_${stream}`)] as const);
                // What the page showed, in pence: an amount that changed since then is not put back.
                const was = fields[`was_${stream}`];
                const shown =
                  typeof was === "string" && /^\d{0,12}$/.test(was)
                    ? [["was_pence", was === "" ? null : Number(was)] as const]
                    : [];
                return boxes.length
                  ? [[stream, Object.fromEntries([...boxes, ...shown])] as const]
                  : [];
              }),
            ),
          };
        case "reports":
          return {
            payments: [
              ...(["cash", "card"] as const).flatMap((kind) =>
                ids(kind).map((id) => ({
                  kind,
                  till_id: id,
                  pence: amount(`${kind}_${id}`, true),
                })),
              ),
              ...PAY_TYPES.map((kind) => ({ kind, pence: amount(`pay_${kind}`, true) })),
            ].filter((p) => p.pence !== null),
          };
        case "other":
          return {
            other: OTHER_KINDS.flatMap((kind) => {
              const pence = amount(`other_${kind}`);
              const what = blank(fields[`what_${kind}`]);
              return pence ? [{ kind, pence, ...(what ? { what } : {}) }] : [];
            }),
            events: ids("event"),
          };
        case "unused":
          return {
            not_used: ids("unused").map((id) => ({ till_id: id, reason: words(`unused_${id}`) })),
          };
        case "reasons":
          return {
            reasons: [
              ...ids("reason").map((id) => ({ till_id: id, reason: words(`reason_${id}`) })),
              { reason: words("reason_day") },
            ].filter((r) => r.reason !== null),
          };
      }
    };
    return { location: v.location, day: v.day, version: v.version, payload: payload() };
  });

/** Handing in, and signing: `seen` is the mark of the figures on the page. */
export const dayMoveSchema = z.object({ ...at, seen: z.string().max(64).optional() });
/** Sending back, and opening a closed day again. */
export const dayBackSchema = z.object({ ...at, reason });

export const bankingSchema = z
  .object({
    location,
    on: day("bankedOn"),
    amount: pounds("banked", { min: 1 }).refine((v) => v !== null, "banked"),
    reference: optional(z.string().max(80, "payReference")),
  })
  .transform((v) => ({ ...v, pence: v.amount }));
export const undoBankingSchema = z.object({ location, id: z.uuid() });

/** What was bought with cash from a till. The bill is that amount, so only its VAT is asked. */
export const paidOutSchema = z
  .object({
    id: z.uuid(),
    pence: z.coerce.number().int().min(1),
    supplier: z.preprocess(blank, z.string("supplier").min(2, "supplier").max(120, "supplier")),
    line: z.preprocess(blank, z.string("line").max(40, "line")),
    area: z.string("line").max(40, "line"),
    vat: pounds("vat", { min: 0 }),
  })
  .refine((v) => (v.vat ?? 0) < v.pence, "paidOutVat")
  .transform((v) => ({
    id: v.id,
    bill: {
      supplier_name: v.supplier,
      line: v.line,
      area: v.area,
      net_pence: v.pence - (v.vat ?? 0),
      vat_pence: v.vat ?? 0,
    },
  }));
