// Taventra Hub · checks for clock-in photos (shared by the clock-photo Edge Function and tests).

/** The bucket's own limit (300 KB); the tablet sends about 30–80 KB. */
export const MAX_PHOTO_BYTES = 307_200;

/** Tickets are 24 random bytes as lower-case hex (made by public.kiosk_clock). */
export const isTicket = (value: string | null | undefined): value is string =>
  typeof value === "string" && /^[0-9a-f]{48}$/.test(value);

/** null when the bytes are a JPEG within the size limit; otherwise why not. */
export function checkPhoto(bytes: Uint8Array): "empty" | "too_large" | "not_jpeg" | null {
  if (bytes.byteLength === 0) return "empty";
  if (bytes.byteLength > MAX_PHOTO_BYTES) return "too_large";
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return "not_jpeg";
  return null;
}
