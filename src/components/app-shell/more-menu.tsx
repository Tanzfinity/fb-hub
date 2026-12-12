"use client";

import { ItemCount } from "./live-badge";

import { useId, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import Link from "@/components/ui/link";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { LIST_ICON_TONE, ListRows, RowChevron } from "@/components/ui/list-row";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { ExternalNote, externalProps, NavIcon, type NavItem } from "./nav-link";
import { isNavItemActive } from "./nav-model";
import { filterMoreSections, type MoreSection } from "./more-sections";

/**
 * A menu page as a list row (More, Me): the tinted icon, the name, any count and the chevron,
 * styled like `ListRow`. The whole row is the link, at least 56 px tall.
 */
export function NavRow({
  item,
  newTab,
  area,
}: {
  item: NavItem;
  newTab?: string;
  /** In a header area's list: the icon tile takes that area's tint and ink. */
  area?: boolean;
}) {
  const active = isNavItemActive(item, usePathname());
  return (
    <Link
      href={item.href}
      {...externalProps(item)}
      aria-current={active ? "page" : undefined}
      className="hover:bg-surface-muted flex min-h-14 items-center gap-3 px-4 py-3 focus-visible:outline-offset-[-3px]"
    >
      <span
        className={cn(
          "inline-flex size-9 shrink-0 items-center justify-center rounded-full [&_svg]:size-4",
          area ? "bg-(--area-soft) text-(--area-ink)" : LIST_ICON_TONE.accent,
        )}
      >
        <NavIcon name={item.icon} />
      </span>
      <span
        className={cn(
          "text-foreground min-w-0 flex-1 truncate text-sm sm:text-[15px]",
          active ? "font-bold" : "font-semibold",
        )}
      >
        {item.label}
        <ItemCount item={item}>
          {(n) => (n ? <span className="sr-only"> ({n})</span> : null)}
        </ItemCount>
        <ExternalNote item={item} newTab={newTab} />
      </span>
      <ItemCount item={item}>{(n) => <CountPill count={n} tone="ink" />}</ItemCount>
      <RowChevron />
    </Link>
  );
}

/**
 * The More page's menu: every page under its group heading, with a box that filters the list as
 * you type (a page's name or its group's name). When nothing matches it offers the full search.
 */
export function MoreMenu({
  sections,
  label,
  searchHref,
  newTab,
}: {
  sections: MoreSection[];
  /** The navigation landmark's name. */
  label: string;
  /** The workspace search page, offered when no page matches. */
  searchHref: string;
  /** "(opens in a new tab)", said after Help. */
  newTab: string;
}) {
  const t = useTranslations("moreMenu");
  const id = useId();
  const [query, setQuery] = useState("");
  const q = query.trim();
  const shown = filterMoreSections(sections, q);
  const count = shown.reduce((n, s) => n + s.items.length, 0);

  return (
    <nav aria-label={label} className="flex flex-col gap-5">
      <SearchField
        id={`${id}-find`}
        label={t("find")}
        hideLabel
        placeholder={t("find")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoComplete="off"
        enterKeyHint="search"
      />
      <p role="status" className="sr-only">
        {q ? t("found", { count }) : ""}
      </p>
      {shown.length === 0 ? (
        <Card>
          <EmptyState
            icon={Search}
            title={t("none", { q })}
            action={
              <Link
                href={`${searchHref}?q=${encodeURIComponent(q)}`}
                className="text-accent-text inline-flex min-h-11 items-center text-sm font-semibold hover:underline"
              >
                {t("searchFor", { q })}
              </Link>
            }
          />
        </Card>
      ) : (
        shown.map((s) => {
          const headingId = `${id}-${s.key}`;
          return (
            <section
              key={s.key}
              aria-labelledby={s.label ? headingId : undefined}
              className={cn("flex flex-col gap-2", s.area && `header-area area-${s.area}`)}
            >
              {s.label ? (
                <h2
                  id={headingId}
                  className={cn(
                    "eyebrow px-1",
                    s.area && "flex items-center gap-2 text-(--area-ink)",
                  )}
                >
                  {s.area ? (
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-full bg-(--area)"
                    />
                  ) : null}
                  {s.label}
                </h2>
              ) : null}
              <ListRows>
                {s.items.map((item) => (
                  <NavRow key={item.href} item={item} newTab={newTab} area={!!s.area} />
                ))}
              </ListRows>
            </section>
          );
        })
      )}
    </nav>
  );
}
