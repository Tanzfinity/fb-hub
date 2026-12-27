import { z } from "zod";
import { TYPED_KINDS, type TypedKind } from "./money-held";
import { parsePounds } from "./money";
import { day } from "./schemas";

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** What a property holds at the end of a day: the boxes that changed. The database checks everything again. */
export const heldSchema = z
  .looseObject({ locationId: z.uuid("property"), on: day("date") })
  .transform((v, ctx) => {
    const changes: { kind: TypedKind; pence: number | null; was: number | null }[] = [];
    for (const kind of TYPED_KINDS) {
      if (typeof v[kind] !== "string") continue;
      const typed = parsePounds(text(v[kind]));
      if (!typed.ok || (typed.pence !== null && typed.pence < 0)) {
        ctx.addIssue({ code: "custom", message: "heldAmount" });
        return z.NEVER;
      }
      const was = parsePounds(text(v[`was_${kind}`]));
      const before = was.ok ? was.pence : null;
      if (before !== typed.pence) changes.push({ kind, pence: typed.pence, was: before });
    }
    return { locationId: v.locationId, on: v.on, changes };
  });
