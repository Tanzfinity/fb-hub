import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Badge } from "@/components/ui/feedback";
import { GlassPanel } from "@/components/ui/glass-panel";
import { SeeMoreLink } from "@/components/ui/see-more-link";
import { actionIcon, getActionItems } from "@/components/action-centre/action-list";
import type { NavGroupKey } from "@/components/app-shell/nav-model";
import { actionRowView } from "@/core/action-centre";
import { overdueLabel } from "@/core/late-by";
import type { Workspace } from "@/core/tenancy";
import { nowMs } from "@/core/time";
import { areaNeedsYou } from "./needs-you";

/** Rows in the panel; the rest are counted in "See more". */
export const NEEDS_YOU_ROWS = 3;

/**
 * "Needs you" (plan 2026-12-13, L4): the area header's clear-glass panel with the area's three
 * most urgent open items from the Action Centre (the same request-cached list the Attention card
 * shows), then "See more (n)" to the Action Centre filtered to this area. Nothing is shown when
 * the list could not be loaded: the Attention card says so instead.
 */
export async function NeedsYouPanel({
  ws,
  area,
  locationId,
}: {
  ws: Workspace;
  area: NavGroupKey;
  locationId?: string;
}) {
  const all = await getActionItems(ws);
  if (!all) return null;
  const [t, ta, tc] = await Promise.all([
    getTranslations("areaDashboard"),
    getTranslations("actionCentre"),
    getTranslations("common"),
  ]);
  const items = areaNeedsYou(all, area, locationId);
  const shown = items.slice(0, NEEDS_YOU_ROWS);
  const base = `/app/${ws.organisation.slug}`;
  const now = nowMs();
  return (
    <GlassPanel
      kicker={t("needsKicker")}
      title={t("needsTitle")}
      count={items.length}
      footer={
        <SeeMoreLink
          href={`${base}/actions?nav=${area}`}
          total={items.length}
          shown={shown.length}
        />
      }
    >
      {shown.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("needsNone")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((item) => {
            const Icon = actionIcon(item.kind);
            const view = actionRowView(item, now);
            return (
              <li key={`${item.kind}-${item.ref_id}`} data-needs-you={item.kind}>
                <Link
                  href={`${base}${item.link}`}
                  className="hover:bg-surface/60 -mx-2 flex min-h-11 items-center gap-3 rounded-xl px-2 py-1"
                >
                  <span
                    aria-hidden
                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-(image:--band) text-white [&_svg]:size-4"
                  >
                    <Icon />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-bold">{item.title}</span>
                    <span className="text-muted-foreground block truncate text-xs">
                      {[ta(`kinds.${item.kind}`), view.late ? overdueLabel(view.late, tc) : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <Badge tone={view.pill}>{ta(`severity.${item.severity}`)}</Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </GlassPanel>
  );
}
