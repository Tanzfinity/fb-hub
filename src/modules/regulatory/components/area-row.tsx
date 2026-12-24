import { getTranslations } from "next-intl/server";
import { TableCell, TableRow, TableRowHead } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { formatDate } from "@/core/time";
import { badgeFor, isUnverified } from "../status";
import type { AreaCard } from "../shape";

const BADGE_TONE = {
  new: "info",
  updated: "warning",
  under_review: "neutral",
  verified: "success",
} as const;

/**
 * One area on the Feed: its newest three items, or why there are none (not monitored yet, or
 * no updates since the last successful check). The area's name opens its workspace in a new tab,
 * as the spec asks, and says so to screen readers.
 */
export async function AreaRow({
  card,
  href,
  lastSuccessAt,
  now,
}: {
  card: AreaCard;
  href: string;
  lastSuccessAt: string | null;
  now: Date;
}) {
  const t = await getTranslations("regulatory");
  return (
    <TableRow>
      <TableRowHead className="align-top">
        <Link
          href={href}
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center underline-offset-4 hover:underline sm:min-h-0"
        >
          <span>
            {t(`categories.${card.category}`)}
            <span className="sr-only"> {t("card.opensInNewTab")}</span>
          </span>
        </Link>
      </TableRowHead>
      <TableCell className="min-w-52 align-top">
        {card.items.length === 0 ? (
          <span className="text-muted-foreground">
            {!card.monitored
              ? t("card.notMonitored")
              : lastSuccessAt
                ? t("card.noUpdatesSince", { date: formatDate(lastSuccessAt) })
                : t("card.noUpdates")}
          </span>
        ) : (
          <ul className="flex flex-col gap-2">
            {card.items.map((item) => {
              const badge = badgeFor(item, now);
              return (
                <li key={item.id}>
                  <span className="font-semibold">{item.title}</span>
                  <span className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-sm">
                    <span>
                      {[
                        item.authority,
                        item.docType ? t(`docTypes.${item.docType}`) : null,
                        formatDate(item.publishedAt ?? item.firstSeenAt),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {badge ? <Badge tone={BADGE_TONE[badge]}>{t(`badges.${badge}`)}</Badge> : null}
                    {isUnverified(item.status) ? (
                      <Badge tone="neutral">{t("unverified")}</Badge>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </TableCell>
      <TableCell className="align-top whitespace-nowrap">
        {card.monitored && lastSuccessAt ? formatDate(lastSuccessAt) : "—"}
      </TableCell>
    </TableRow>
  );
}
