import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { formatDate } from "@/core/time";
import { isUnverified, type PlatformStatus } from "../status";
import type { ListItem } from "../items";

/** A list of documents, each linking to its item page. */
export async function ItemList({ items, itemHref }: { items: ListItem[]; itemHref: string }) {
  const t = await getTranslations("regulatory");
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.id}>
          <Card className="flex flex-col gap-2 p-4">
            <Link
              href={`${itemHref}/${item.id}`}
              className="hover:text-accent-text inline-flex min-h-11 items-center text-[15px] font-semibold hover:underline"
            >
              {item.title}
            </Link>
            <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {item.authority ? <span>{item.authority}</span> : null}
              {item.doc_type ? <span>{t(`docTypes.${item.doc_type}`)}</span> : null}
              <span>
                {item.jurisdictions.length === 0 || item.jurisdictions.length === 4
                  ? t("item.allNations")
                  : item.jurisdictions.map((n) => t(`nations.${n}`)).join(", ")}
              </span>
              <span>
                {item.published_at
                  ? t("workspace.published", { date: formatDate(item.published_at) })
                  : t("workspace.firstSeen", { date: formatDate(item.first_seen_at) })}
              </span>
              {item.effective_from ? (
                <span>{t("workspace.effective", { date: formatDate(item.effective_from) })}</span>
              ) : null}
              {isUnverified(item.status as PlatformStatus) ? (
                <Badge tone="neutral">{t("unverified")}</Badge>
              ) : (
                <Badge tone={item.status === "verified" ? "success" : "warning"}>
                  {t(`item.statuses.${item.status}`)}
                </Badge>
              )}
            </p>
          </Card>
        </li>
      ))}
    </ul>
  );
}
