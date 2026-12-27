"use client";

import Link from "@/components/ui/link";
import { PhoneIcon } from "./phone-icon";
import { openPhoneMenu, opensElsewhere } from "./phone-menu-state";
import type { Tile } from "./phone-tiles-shape";

/**
 * The 3D tiles, three across (owner's pictures, 27/12/2026); two with very large text. An area opens its list; until
 * JavaScript has loaded, it is a link to All pages, so it always works.
 */
export function PhoneTiles({ tiles, label }: { tiles: Tile[]; label: string }) {
  return (
    <nav aria-label={label}>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(max(5rem,30%),1fr))] gap-2">
        {tiles.map((tile) => (
          <li key={tile.key} className="flex min-w-0">
            <Link
              href={tile.href}
              data-tile={tile.key}
              {...(tile.opens
                ? {
                    "data-opens-menu": "",
                    onClick: (e: React.MouseEvent) => {
                      if (opensElsewhere(e)) return;
                      e.preventDefault();
                      openPhoneMenu(tile.opens!);
                    },
                  }
                : {})}
              className="border-border bg-surface flex min-h-[100px] min-w-0 flex-1 flex-col items-center rounded-(--radius-box) border px-0.5 pt-2.5 pb-1.5 text-center shadow-(--shadow-md) transition-transform duration-150 motion-safe:active:scale-96"
            >
              <PhoneIcon name={tile.icon} className="h-11 w-[58px]" />
              <span className="flex w-full flex-1 items-center justify-center pt-[3px] text-sm leading-[1.18] font-semibold max-[340px]:text-[13px]">
                <span className="max-w-full min-w-0 break-words">{tile.label}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
