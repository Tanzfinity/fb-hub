"use server";

import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

/**
 * The property tablet. Nobody is signed in on it: the secret tablet link and
 * the person's PIN are checked by the database (five wrong PINs lock for 15
 * minutes), which also records the event and the tablet's location if allowed.
 */
const schema = z.object({
  token: z.string().min(20).max(100),
  membershipId: z.uuid(),
  pin: z.string().regex(/^\d{4,6}$/),
  action: z.enum(["in", "break_start", "break_end", "out"]),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
  accuracy: z.number().min(0).max(100000).nullable(),
});

export type KioskResult =
  | { ok: true; state: string; name: string; at: number }
  | { ok: false; message: string; wrongPin?: boolean; at: number };

export async function kioskClock(input: z.input<typeof schema>): Promise<KioskResult> {
  const t = await getTranslations("time.kiosk");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, message: t("wrongPin"), wrongPin: true, at: Date.now() };
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("kiosk_clock", {
    p_token: d.token,
    p_membership: d.membershipId,
    p_pin: d.pin,
    p_action: d.action,
    p_lat: d.lat,
    p_lng: d.lng,
    p_accuracy: d.accuracy,
  });
  if (error) {
    // Our own database messages (P0001) are written for people; anything else is generic.
    return {
      ok: false,
      message: error.code === "P0001" ? error.message : t("failed"),
      at: Date.now(),
    };
  }
  const result = (data ?? {}) as { error?: string; state?: string; name?: string };
  if (result.error === "wrong_pin")
    return { ok: false, message: t("wrongPin"), wrongPin: true, at: Date.now() };
  return { ok: true, state: result.state ?? "out", name: result.name ?? "", at: Date.now() };
}
