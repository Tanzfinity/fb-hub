"use client";

import { usePathname } from "next/navigation";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { ItemCount } from "./live-badge";
import { NavIcon, type NavItem } from "./nav-link";
import { isNavItemActive } from "./nav-model";

/**
 * The pinned pages beside the logo (each person's own, up to six; Phase A1) on the header band (board
 * APP0): a see-through strip with white labels, the open page raised as a white pill with navy
 * text. Labels show from 1024 px; below, icons with their names for screen readers.
 */
export function HeaderPins({
  pins,
  label,
  editor,
}: {
  pins: NavItem[];
  label: string;
  /** "Customise pins", at the end of the strip. */
  editor?: React.ReactNode;
}) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="min-w-0">
      <ul className="band-strip flex items-center gap-0.5 rounded-2xl p-1">
        {pins.map((pin) => {
          const active = isNavItemActive(pin, pathname);
          return (
            <li key={pin.href}>
              <Link
                href={pin.href}
                aria-current={active ? "page" : undefined}
                title={pin.label}
                className={cn(
                  "flex h-10 items-center gap-2 rounded-xl px-3 text-sm whitespace-nowrap",
                  active
                    ? "band-pill font-extrabold"
                    : "font-semibold text-white hover:bg-white/15",
                )}
              >
                <NavIcon name={pin.icon} className="size-4 shrink-0" />
                <span className="max-[1439px]:sr-only">{pin.label}</span>
                <ItemCount item={pin}>
                  {(n) => (
                    <>
                      {n ? <span className="sr-only"> ({n})</span> : null}
                      <CountPill count={n} />
                    </>
                  )}
                </ItemCount>
              </Link>
            </li>
          );
        })}
        {editor ? <li>{editor}</li> : null}
      </ul>
    </nav>
  );
}
