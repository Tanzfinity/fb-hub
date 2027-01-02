import { z } from "zod";
import { LEFT_OUT, MATCH_LINES } from "./import/match";
import { AREAS } from "./statement";

/** What the pages of the accounting software send. Words on a failure: finance.errors. */

const parsed = (message: string) =>
  z.string(message).transform((v, ctx) => {
    try {
      return JSON.parse(v) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    }
  });
const id = z.string().min(1).max(200);
const seen = z.string("matches").min(1, "matches").max(200, "matches");

const options = z.object({
  id,
  name: z.string().trim().min(1).max(200),
  options: z
    .array(
      z.object({
        id,
        name: z.string().trim().min(1).max(200),
        /** null: it stays with the whole company. */
        location: z.uuid().nullable(),
      }),
    )
    .max(200),
});

/** How a company's accounts are divided. The fields of the two other ways are sent too and not read. */
export const splitSchema = z
  .object({
    link: z.uuid(),
    seen,
    how: z.enum(["whole", "one", "split"], "splitHow"),
    one: z.string().optional(),
    split: z.string().optional(),
  })
  .transform((v, ctx) => {
    if (v.how === "whole") return { ...v, p_split: {} };
    if (v.how === "one") {
      if (z.uuid().safeParse(v.one).success) return { ...v, p_split: { location: v.one! } };
      ctx.addIssue({ code: "custom", message: "splitOne" });
      return z.NEVER;
    }
    const split = parsed("splitWhich").pipe(options).safeParse(v.split);
    if (!split.success) {
      ctx.addIssue({ code: "custom", message: "splitWhich" });
      return z.NEVER;
    }
    if (!split.data.options.some((o) => o.location)) {
      ctx.addIssue({ code: "custom", message: "splitNone" });
      return z.NEVER;
    }
    return { ...v, p_split: split.data };
  });
export const linkSchema = z.object({ link: z.uuid() });

/** "Use these figures": what the page showed, the matches that differ from the saved ones, and the people behind the wages. */
export const useSchema = z.object({
  read: z.uuid(),
  /** Only for the words of the answer. */
  month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])-01$/),
  seen,
  choices: parsed("matches").pipe(
    z
      .array(
        z.object({
          location: z.uuid().nullable(),
          key: z.string().min(1).max(450),
          line: z.enum([...MATCH_LINES, LEFT_OUT]).nullable(),
          area: z.enum(AREAS).nullable(),
        }),
        "matches",
      )
      .max(5_000, "matches"),
  ),
  people: parsed("people").pipe(
    z.record(
      z.union([z.uuid(), z.literal("business")]),
      z.number("people").int("people").min(1, "people").max(100_000, "people").nullable(),
      "people",
    ),
  ),
});
