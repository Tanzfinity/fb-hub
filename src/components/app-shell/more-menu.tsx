"use client";

import { ItemCount } from "./live-badge";

import { useId, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import Link from "@/components/ui/link";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { LIST_ICON_TONE, RowChevron } from "@/components/ui/list-row";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { ExternalNote, NavIcon, type NavItem } from "./nav-link";
import { externalProps } from "./shell-values";
import { isNavItemActive } from "./nav-model";
import { filterMoreSections, type MoreSection } from "./more-sections";

/**
 * A menu page as a list row (Me): the tinted icon, the name, any count and the chevron,
 * styled like `ListRow`. The whole row is the link, at least 56 px tall.
 */
export function NavRow({ item, newTab }: { item: NavItem; newTab?: string }) {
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
          LIST_ICON_TONE.accent,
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
 * The All pages page: every page as a word under its menu's name, with a box that filters the list as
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
        <div className="gap-x-10 md:columns-2">
          {shown.map((s) => {
            const headingId = `${id}-${s.key}`;
            return (
              <section
                key={s.key}
                aria-labelledby={s.label ? headingId : undefined}
                className="mb-6 break-inside-avoid"
              >
                {s.label ? (
                  <h2 id={headingId} className="pb-1 text-base font-bold">
                    {s.label}
                  </h2>
                ) : null}
                <ul>
                  {s.items.map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        {...externalProps(item)}
                        className="flex min-h-11 items-center gap-2 text-[15px] underline-offset-4 hover:underline"
                      >
                        {item.label}
                        <ExternalNote item={item} newTab={newTab} />
                        <ItemCount item={item}>
                          {(n) => (
                            <>
                              {n ? <span className="sr-only"> ({n})</span> : null}
                              <CountPill count={n} />
                            </>
                          )}
                        </ItemCount>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </nav>
  );
}
