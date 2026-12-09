/**
 * The Overview header backgrounds (owner-approved boards, 09/12/2026): nine designs drawn
 * for Taventra (`scripts/backgrounds/generate.py` writes them to `public/backgrounds/`), all
 * dark enough for white text. Each person picks their own; for now the choice is kept in a
 * cookie on the device (no personal data, only the design's id).
 */
export const HEADER_BACKGROUNDS = [
  "aurora",
  "tide",
  "skyline",
  "coast",
  "alpine",
  "botanical",
  "contour",
  "geometric",
  "classic",
] as const;

export type HeaderBackground = (typeof HEADER_BACKGROUNDS)[number];

export const DEFAULT_HEADER_BACKGROUND: HeaderBackground = "aurora";
export const HEADER_BACKGROUND_COOKIE = "fbhub-header-bg";

export function parseHeaderBackground(value: string | undefined): HeaderBackground {
  return (HEADER_BACKGROUNDS as readonly string[]).includes(value ?? "")
    ? (value as HeaderBackground)
    : DEFAULT_HEADER_BACKGROUND;
}

export function headerBackgroundSrc(id: HeaderBackground, shape: "wide" | "phone"): string {
  return `/backgrounds/${id}-${shape}.svg`;
}

/** The `document.cookie` string that remembers a choice on this device for a year. */
export function headerBackgroundCookie(id: HeaderBackground): string {
  return `${HEADER_BACKGROUND_COOKIE}=${id}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
