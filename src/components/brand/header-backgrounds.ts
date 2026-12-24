/**
 * The Overview header backgrounds (owner-approved boards, 09/12/2026): nine designs drawn
 * for Taventra (`scripts/backgrounds/generate.py` writes them to `public/backgrounds/`), in the
 * Sunrise colours since 24/12/2026 and dark enough for white text wherever text sits. Each person picks their own, or uses a photo of their own
 * (part 2, 09/12/2026). The choice is saved to the person's account
 * (`public.header_backgrounds`, written by `set_header_background()`); the device cookie
 * from part 1 is only a fallback until they first save.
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

/** The cookie string that forgets the device choice once it is saved to the account. */
export function clearHeaderBackgroundCookie(): string {
  return `${HEADER_BACKGROUND_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

/** Private bucket; paths are {organisation_id}/{user_id}/{uuid}.{jpg|png|webp}. */
export const HEADER_PHOTO_BUCKET = "header-photos";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PHOTO_FILE = new RegExp(`^${UUID}\\.(jpg|jpeg|png|webp)$`);

/** Our own path rule (the database checks it again, and that the file exists). */
export function isOwnHeaderPhotoPath(path: string, orgId: string, userId: string): boolean {
  const parts = path.split("/");
  return (
    parts.length === 3 && parts[0] === orgId && parts[1] === userId && PHOTO_FILE.test(parts[2])
  );
}

export function newHeaderPhotoPath(orgId: string, userId: string): string {
  return `${orgId}/${userId}/${crypto.randomUUID()}.jpg`;
}

const shade = (percent: number) => `color-mix(in srgb, var(--sidebar) ${percent}%, transparent)`;
/** Dark on the side where the text sits, so white text stays readable on any photo. */
const PHOTO_SHADE = `linear-gradient(90deg, ${shade(90)}, ${shade(72)} 55%, ${shade(30)})`;
const PHOTO_VEIL = `linear-gradient(${shade(45)}, ${shade(45)})`;

/** The CSS `background-image` for the header: a drawn design, or the person's photo under the shade. */
export function headerBackgroundImage(
  selected: HeaderBackground | "photo",
  photoUrl: string | null,
  shape: "wide" | "phone",
): string {
  if (selected === "photo" && photoUrl) {
    const photo = `url("${photoUrl.replace(/"/g, "%22")}")`;
    return shape === "phone"
      ? `${PHOTO_VEIL}, ${PHOTO_SHADE}, ${photo}`
      : `${PHOTO_SHADE}, ${photo}`;
  }
  const id = selected === "photo" ? DEFAULT_HEADER_BACKGROUND : selected;
  return `url("${headerBackgroundSrc(id, shape)}")`;
}
