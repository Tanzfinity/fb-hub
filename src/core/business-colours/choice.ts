import { z } from "zod";
import { readHex } from "./maths";
import { isPaletteId, type PaletteId } from "./palettes";

/**
 * What a business chose (`organisations.app_colours`): one of the 17 palettes, or its own two
 * colours and perhaps a page tint. Null is Sunrise, Taventra Hub's own look.
 */
export type OwnColours = { main: string; support: string; page?: string };
export type BusinessColours = { palette: PaletteId } | OwnColours;

const stored = z.string().regex(/^#[0-9a-f]{6}$/);
const storedColours = z.union([
  z.strictObject({ palette: z.custom<PaletteId>(isPaletteId) }),
  z.strictObject({ main: stored, support: stored, page: stored.optional() }),
]);

/** A stored value, checked again: anything unknown or damaged is Sunrise. */
export function readBusinessColours(value: unknown): BusinessColours | null {
  const parsed = storedColours.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const typed = z.string().transform((text, ctx) => {
  const hex = readHex(text);
  if (hex) return hex;
  ctx.addIssue({ code: "custom" });
  return z.NEVER;
});

/** The form in Settings, Colours, to what is stored: null for Sunrise. */
export const colourForm = z.union([
  z.object({ choice: z.literal("sunrise") }).transform(() => null),
  z.object({ choice: z.custom<PaletteId>(isPaletteId) }).transform((f) => ({ palette: f.choice })),
  z
    .object({
      choice: z.literal("own"),
      main: typed,
      support: typed,
      page: z.union([
        z
          .string()
          .regex(/^\s*$/)
          .transform(() => undefined),
        typed,
      ]),
    })
    .transform(({ main, support, page }) => (page ? { main, support, page } : { main, support })),
]);
