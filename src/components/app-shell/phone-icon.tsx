import { cn } from "@/lib/utils";
import type { PhoneIconKey } from "./phone-icon-map";

/**
 * A 3D symbol of the phone design, in the light and the dark drawing: the theme shows one, and the
 * other is not downloaded (a lazy picture that is not displayed). Its box keeps its size, so
 * nothing moves when the picture arrives or fails.
 */
export function PhoneIcon({ name, className }: { name: PhoneIconKey; className: string }) {
  return (
    <span aria-hidden className={cn("phone-symbol relative block shrink-0", className)}>
      {(["light", "dark"] as const).map((theme) => (
        // Ready-made small files: the picture service would only add a request.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={theme}
          alt=""
          src={`/phone-icons/${theme}/${name}.webp`}
          loading="lazy"
          decoding="async"
          draggable={false}
          data-theme-picture={theme}
          className="absolute inset-0 size-full object-contain"
        />
      ))}
    </span>
  );
}
