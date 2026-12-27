"use client";

import { ItemCount } from "./live-badge";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import Link from "@/components/ui/link";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { SearchField } from "@/components/ui/search-field";
import { CountPill } from "./count-pill";
import { ExternalNote } from "./nav-link";
import { PhoneIcon } from "./phone-icon";
import type { PhoneLook } from "./phone-look";
import { externalProps } from "./shell-values";
import { filterMoreSections, type MoreSection } from "./more-sections";

/**
 * The All pages page: every page as a word under its menu's name, with a box that filters the list as
 * you type (a page's name or its group's name). When nothing matches it offers the full search.
 */
export function MoreMenu({
  sections,
  label,
  searchHref,
  newTab,
  looks,
}: {
  sections: MoreSection[];
  /** The navigation landmark's name. */
  label: string;
  /** The workspace search page, offered when no page matches. */
  searchHref: string;
  /** "(opens in a new tab)", said after Help. */
  newTab: string;
  /** Each page's symbol and line, by address: on a phone the pages are picture rows. */
  looks: Record<string, PhoneLook>;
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
                  <h2
                    id={headingId}
                    className="pb-1 text-base font-bold max-md:pb-2 max-md:text-lg max-md:font-semibold"
                  >
                    {s.label}
                  </h2>
                ) : null}
                <ul className="max-md:flex max-md:flex-col max-md:gap-2.5">
                  {s.items.map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        {...externalProps(item)}
                        className="max-md:border-border max-md:bg-surface flex min-h-11 items-center gap-2 text-[15px] underline-offset-4 hover:underline max-md:min-h-20 max-md:gap-3.5 max-md:rounded-(--radius-box) max-md:border max-md:px-3.5 max-md:py-3 max-md:shadow-(--shadow-md)"
                      >
                        {looks[item.href] ? (
                          <PhoneIcon
                            name={looks[item.href].icon}
                            className="h-[47px] w-[52px] md:hidden"
                          />
                        ) : null}
                        <span className="min-w-0 max-md:flex-1">
                          <span className="max-md:block max-md:text-base max-md:leading-6 max-md:font-semibold">
                            {item.label}
                            <ExternalNote item={item} newTab={newTab} />
                          </span>
                          {looks[item.href]?.line ? (
                            <span className="text-muted-foreground block text-sm leading-5 md:hidden">
                              {looks[item.href].line}
                            </span>
                          ) : null}
                        </span>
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
