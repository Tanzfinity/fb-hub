import { getTranslations } from "next-intl/server";
import { BedDouble, ShieldCheck, Users, UtensilsCrossed, type LucideIcon } from "lucide-react";
import Link from "@/components/ui/link";
import { buildNav } from "@/components/app-shell/nav-items";
import type { DashCtx } from "./registry";
import { areaTiles, type AreaKey } from "./area-tiles";

const ICONS: Record<AreaKey, LucideIcon> = {
  rooms: BedDouble,
  fnb: UtensilsCrossed,
  people: Users,
  safety: ShieldCheck,
};

/**
 * The phone hero's area tiles: Rooms, F&B, People and Safety as glass tiles (owner's choice,
 * option B, 09/12/2026): frosted over the header background, the icon on a solid turquoise
 * disc, the area's name in white, each opening the first page of that group in the
 * person's menu. Built from the same menu model as the sidebar (`buildNav`), so a group the
 * menu hides has no tile. No figures.
 */
export async function AreaTilesNav({ ctx }: { ctx: DashCtx }) {
  const t = await getTranslations("app.dashboard.areas");
  const tiles = areaTiles(await buildNav(ctx.ws));
  if (tiles.length === 0) return null;
  return (
    <nav aria-label={t("label")}>
      <ul className="grid grid-cols-4 gap-2.5">
        {tiles.map(({ key, href }) => {
          const Icon = ICONS[key];
          return (
            <li key={key} className="min-w-0" data-tile={key}>
              <Link
                href={href}
                className="border-sidebar-foreground/30 bg-sidebar-foreground/[0.13] text-sidebar-foreground hover:bg-sidebar-foreground/20 focus-visible:outline-accent flex h-[84px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border px-1 text-center text-[13px] leading-tight font-semibold shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_14px_26px_-12px_rgb(0_0_0/0.7)] backdrop-blur-md focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <span
                  aria-hidden="true"
                  className="bg-accent text-accent-foreground grid size-[38px] shrink-0 place-items-center rounded-full shadow-[0_4px_10px_-2px_rgb(32_214_190/0.55)]"
                >
                  <Icon aria-hidden className="size-5" />
                </span>
                {t(key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
