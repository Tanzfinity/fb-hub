"use server";

import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { KioskState } from "./kiosk-pad";

/**
 * The property tablet. Nobody is signed in on it: the secret tablet link and the
 * person's system-issued PIN are checked by the database (five wrong PINs pause the
 * tablet for two minutes), which also records the event and the tablet's location if
 * allowed. Each event returns a one-time photo ticket, used by kioskPhoto.
 */
const token = z.string().min(20).max(100);
const pin = z.string().regex(/^\d{4}$/);
const identifySchema = z.object({ token, pin });
const clockSchema = z.object({
  token,
  pin,
  action: z.enum(["in", "break_start", "break_end", "out"]),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
  accuracy: z.number().min(0).max(100000).nullable(),
  noPhotoReason: z.enum(["camera_unavailable", "camera_denied", "capture_failed"]).nullable(),
});

export type KioskPerson = {
  name: string;
  state: KioskState;
  since: string | null;
  breakSince: string | null;
  /** When they clocked in and never clocked out, more than 24 hours ago. */
  missed: string | null;
};

export type KioskError = "wrong_pin" | "locked" | "not_here" | "no_kiosk" | "failed";

export type KioskReply =
  | { ok: true; person: KioskPerson; ticket: string | null; outside: boolean }
  | { ok: false; error: KioskError; retryIn?: number; message?: string };

type Raw = {
  error?: string;
  retry_in?: number;
  name?: string;
  state?: KioskState;
  since?: string | null;
  break_since?: string | null;
  missed?: string | null;
  photo_ticket?: string;
  outside?: boolean;
};

function toReply(raw: Raw): KioskReply {
  if (raw.error) {
    const known: KioskError[] = ["wrong_pin", "locked", "not_here", "no_kiosk"];
    const error = known.includes(raw.error as KioskError) ? (raw.error as KioskError) : "failed";
    return { ok: false, error, retryIn: raw.retry_in };
  }
  return {
    ok: true,
    person: {
      name: raw.name ?? "",
      state: raw.state ?? "out",
      since: raw.since ?? null,
      breakSince: raw.break_since ?? null,
      missed: raw.missed ?? null,
    },
    ticket: raw.photo_ticket ?? null,
    outside: raw.outside === true,
  };
}

export async function kioskIdentify(input: z.input<typeof identifySchema>): Promise<KioskReply> {
  const parsed = identifySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "wrong_pin" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("kiosk_identify", {
    p_token: parsed.data.token,
    p_pin: parsed.data.pin,
  });
  if (error) return { ok: false, error: "failed" };
  return toReply((data ?? {}) as Raw);
}

export async function kioskClock(input: z.input<typeof clockSchema>): Promise<KioskReply> {
  const t = await getTranslations("time.kiosk");
  const parsed = clockSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "failed", message: t("failed") };
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("kiosk_clock", {
    p_token: d.token,
    p_pin: d.pin,
    p_action: d.action,
    p_lat: d.lat,
    p_lng: d.lng,
    p_accuracy: d.accuracy,
    p_no_photo_reason: d.noPhotoReason,
  });
  if (error) {
    // Our own database messages (P0001) are written for people; anything else is generic.
    return {
      ok: false,
      error: "failed",
      message: error.code === "P0001" ? error.message : t("failed"),
    };
  }
  return toReply((data ?? {}) as Raw);
}

const MAX_PHOTO_BYTES = 307_200;

/** Sends the photo to the clock-photo Edge Function, which checks the one-time ticket. */
export async function kioskPhoto(fd: FormData): Promise<{ ok: boolean }> {
  const ticket = fd.get("ticket");
  const photo = fd.get("photo");
  if (typeof ticket !== "string" || !/^[0-9a-f]{48}$/.test(ticket)) return { ok: false };
  if (!(photo instanceof Blob) || photo.size === 0 || photo.size > MAX_PHOTO_BYTES)
    return { ok: false };
  if (photo.type !== "image/jpeg") return { ok: false };
  try {
    const res = await fetch(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/clock-photo`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg", "x-clock-ticket": ticket },
      body: await photo.arrayBuffer(),
      signal: AbortSignal.timeout(20_000),
    });
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}
