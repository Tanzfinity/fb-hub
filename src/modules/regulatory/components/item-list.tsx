import { getTranslations } from "next-intl/server";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { formatDate } from "@/core/time";
import { isUnverified, type PlatformStatus } from "../status";
import type { ListItem } from "../items";

/** A list of documents, each linking to its item page. */
export async function ItemList({
  title,
  count,
  items,
  itemHref,
}: {
  title: string;
  count?: number;
  items: ListItem[];
  itemHref: string;
}) {
  const t = await getTranslations("regulatory");
  return (
    <ListRows title={title} count={count}>
      {items.map((item) => (
        <ListRow
          key={item.id}
          href={`${itemHref}/${item.id}`}
          fullTitle
          title={item.title}
          meta={[
            item.authority,
            item.doc_type ? t(`docTypes.${item.doc_type}`) : null,
            item.jurisdictions.length === 0 || item.jurisdictions.length === 4
              ? t("item.allNations")
              : item.jurisdictions.map((n) => t(`nations.${n}`)).join(", "),
            item.published_at
              ? t("workspace.published", { date: formatDate(item.published_at) })
              : t("workspace.firstSeen", { date: formatDate(item.first_seen_at) }),
            item.effective_from
              ? t("workspace.effective", { date: formatDate(item.effective_from) })
              : null,
            isUnverified(item.status as PlatformStatus) ? t("unverified") : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          status={
            isUnverified(item.status as PlatformStatus)
              ? undefined
              : {
                  label: t(`item.statuses.${item.status}`),
                  tone: item.status === "verified" ? "success" : "warning",
                }
          }
        />
      ))}
    </ListRows>
  );
}
