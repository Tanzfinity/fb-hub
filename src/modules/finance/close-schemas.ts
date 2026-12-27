import { z } from "zod";
import { PAY_TYPES } from "./close";
import { blank, day, optional, pounds, tick } from "./schemas";

/** The forms of the daily close. Each failure carries the name of a message under `finance.errors`. The database checks everything again. */

const location = z.uuid("property");
const yes = z.enum(["yes", "no"]).transform((v) => v === "yes");

/** One question at a time: only what it asked is sent, so an answer never writes over another one. */
export const closeSetupSchema = z
  .discriminatedUnion("what", [
    z.looseObject({ what: z.literal("use"), location, use: yes, from: z.unknown().optional() }),
    z.looseObject({ what: z.literal("second"), location, second: yes }),
    z.looseObject({ what: z.literal("hide"), location, hide: yes }),
    z.looseObject({ what: z.literal("reason"), location, over: pounds("closeOver", { min: 0 }) }),
    z.looseObject({ what: z.literal("types"), location }),
    z.looseObject({
      what: z.literal("window"),
      location,
      window: z.coerce.number().int().min(0).max(7),
    }),
  ])
  .transform((v, ctx) => {
    const payload = (): Record<string, unknown> => {
      switch (v.what) {
        case "use": {
          if (!v.use) return { from_day: null };
          const from = day("closeFrom").safeParse(blank(v.from));
          if (!from.success) ctx.addIssue({ code: "custom", message: "closeFrom" });
          return { from_day: from.data };
        }
        case "second":
          return { second_person: v.second };
        case "hide":
          return { hide_report: v.hide };
        case "reason":
          return { reason_over_pence: v.over ?? 0 };
        case "types":
          return { pay_types: PAY_TYPES.filter((k) => v[k] === "on") };
        case "window":
          return { count_window_days: v.window };
      }
    };
    return { location: v.location, payload: payload() };
  });

export const tillSchema = z.object({
  location,
  id: optional(z.uuid()),
  name: z.preprocess(blank, z.string("tillName").min(2, "tillName").max(60, "tillName")),
  float: pounds("tillFloat", { min: 0 }).transform((v) => v ?? 0),
  archived: tick,
});
