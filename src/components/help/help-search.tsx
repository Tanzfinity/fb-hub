"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronRight, Search } from "lucide-react";
import { Input } from "@/components/ui/form-controls";

export type HelpSearchItem = {
  slug: string;
  title: string;
  summary: string;
  section: string;
  /** Step titles and text, lower-cased, for matching. */
  text: string;
};

/** Filters the guides as you type. With an empty box the page shows the sections. */
export function HelpSearch({
  items,
  intro,
  children,
}: {
  items: HelpSearchItem[];
  intro: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useTranslations("help.search");
  const id = useId();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const results = useMemo(
    () =>
      q
        ? items.filter((i) =>
            q
              .split(/\s+/)
              .every((word) =>
                `${i.title} ${i.summary} ${i.section} ${i.text}`.toLowerCase().includes(word),
              ),
          )
        : [],
    [items, q],
  );

  return (
    <>
      <section className="border-border bg-surface border-b">
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-center sm:px-8 sm:py-16">
          {intro}
          <div className="relative mx-auto mt-8 max-w-xl">
            <label htmlFor={id} className="sr-only">
              {t("label")}
            </label>
            <Search
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2"
              aria-hidden
            />
            <Input
              id={id}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("placeholder")}
              className="h-12 pl-11 text-base"
            />
          </div>
        </div>
      </section>
      {q ? (
        <section aria-live="polite" className="mx-auto mt-8 w-full max-w-3xl px-4 sm:px-8">
          <p className="text-muted-foreground mb-3 text-sm">
            {results.length === 0
              ? t("noResults", { query: query.trim() })
              : t("results", { count: results.length })}
          </p>
          <ul className="flex flex-col gap-2">
            {results.map((r) => (
              <li key={r.slug}>
                <Link
                  href={`/help/${r.slug}`}
                  className="border-border bg-surface hover:border-accent flex items-center gap-3 rounded-lg border p-4"
                >
                  <span className="min-w-0 flex-1">
                    <span className="text-accent-text block text-xs font-semibold tracking-wide uppercase">
                      {r.section}
                    </span>
                    <span className="block font-semibold">{r.title}</span>
                    <span className="text-muted-foreground block text-sm">{r.summary}</span>
                  </span>
                  <ChevronRight className="text-muted-foreground size-5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        children
      )}
    </>
  );
}
