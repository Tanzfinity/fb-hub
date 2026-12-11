import { ExternalLink } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { formatDate } from "@/core/time";
import { badgeFor, isUnverified } from "../status";
import type { AreaCard as AreaCardData } from "../shape";

const BADGE_TONE = {
  new: "info",
  updated: "warning",
  under_review: "neutral",
  verified: "success",
} as const;

/**
 * One area on the Feed: its newest three items, or why there are none (not monitored yet, or
 * no updates since the last successful check). The heading link opens the area's workspace in
 * a new tab, as the spec asks, and says so to screen readers.
 */
export async function AreaCard({
  card,
  href,
  lastSuccessAt,
  now,
}: {
  card: AreaCardData;
  href: string;
  lastSuccessAt: string | null;
  now: Date;
}) {
  const t = await getTranslations("regulatory");
  const area = t(`categories.${card.category}`);
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="text-base font-bold">
        <Link
          href={href}
          target="_blank"
          rel="noopener"
          className="hover:text-accent-text inline-flex min-h-11 items-center gap-2 hover:underline"
        >
          {area}
          <ExternalLink className="text-muted-foreground size-4" aria-hidden />
          <span className="sr-only"> {t("card.opensInNewTab")}</span>
        </Link>
      </h2>
      {card.items.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {!card.monitored
            ? t("card.notMonitored")
            : lastSuccessAt
              ? t("card.noUpdatesSince", { date: formatDate(lastSuccessAt) })
              : t("card.noUpdates")}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {card.items.map((item) => {
            const badge = badgeFor(item, now);
            return (
              <li key={item.id} className="flex flex-col gap-1">
                <p className="text-sm font-semibold">{item.title}</p>
                <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  {item.authority ? <span>{item.authority}</span> : null}
                  {item.docType ? <span>{t(`docTypes.${item.docType}`)}</span> : null}
                  <span>{formatDate(item.publishedAt ?? item.firstSeenAt)}</span>
                  {badge ? <Badge tone={BADGE_TONE[badge]}>{t(`badges.${badge}`)}</Badge> : null}
                  {isUnverified(item.status) ? (
                    <Badge tone="neutral">{t("unverified")}</Badge>
                  ) : null}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
