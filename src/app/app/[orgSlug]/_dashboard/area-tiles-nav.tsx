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
 * The phone hero's area tiles (phone board): Rooms, F&B, People and Safety, white tiles with a
 * turquoise icon and the area's name, each opening the first page of that group in the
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
                className="bg-surface text-foreground shadow-card hover:bg-surface-muted focus-visible:outline-accent flex h-[78px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border border-(--card-edge) px-1 text-center text-[13px] leading-tight font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <Icon aria-hidden className="text-accent-text size-[26px] shrink-0" />
                {t(key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
