import type { Tile } from "./phone-tiles-shape";
import { PhoneTiles } from "./phone-tiles";

/** Content lines up with the first page's header: 24 px from the edge, 16 px up to 400 px wide. */
export const PHONE_SIDE = "min-[401px]:max-sm:px-2";

/** The light from the top right and the 3D tiles: the first thing on a phone's Home and Today. */
export function PhoneFirstTiles(props: { tiles: Tile[]; label: string }) {
  return (
    <div className={`${PHONE_SIDE} pt-2 md:hidden`}>
      <div
        aria-hidden
        className="phone-glow phone-glow-below absolute -inset-x-4 -top-4 -z-10 h-[410px] sm:-inset-x-8"
      />
      <PhoneTiles {...props} />
    </div>
  );
}

/** Another try from inside a card. A full page load, so nothing kept from the failed read is used again. */
export function PhoneRetry({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      className="relative flex min-h-11 items-center text-sm font-bold underline underline-offset-4"
    >
      {label}
    </a>
  );
}
