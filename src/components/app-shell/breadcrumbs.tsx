"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import Link from "@/components/ui/link";
import { trailFor, withBack, type WayBack } from "./breadcrumb-trail";
import type { Menu } from "./menu-map";

type Here = { path: string; title: string; back: WayBack | null };

/** What the page shown says about itself: its heading, and its back link when it has one. */
function readPage(main: HTMLElement): Omit<Here, "path"> | null {
  const title = main.querySelector("h1")?.textContent?.trim();
  if (!title) return null;
  const link = main.querySelector("a[data-back]");
  const href = link?.getAttribute("href");
  const label = link?.textContent?.trim();
  return { title, back: href && label ? { href, label } : null };
}

/**
 * Menu › Section › record › this page, above pages that are not in the menus themselves (Phase A3).
 * The trail comes from the menu; the way back and the page's own name are read from the page once
 * it shows, so the pages need no edits. A computer shows this trail and a phone the page's back
 * link, never both (globals.css, `data-trail` and `data-back`).
 */
export function Breadcrumbs({ menus, label }: { menus: Menu[]; label: string }) {
  const pathname = usePathname();
  const [here, setHere] = useState<Here | null>(null);

  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    const read = () => {
      const page = readPage(main);
      if (!page) return;
      setHere((was) =>
        was?.path === pathname &&
        was.title === page.title &&
        was.back?.href === page.back?.href &&
        was.back?.label === page.back?.label
          ? was
          : { path: pathname, ...page },
      );
    };
    read();
    // The heading may arrive after the address changes (the loading screen shows first), and the
    // way back may change with the week or month on show, so keep watching.
    const watch = new MutationObserver(read);
    watch.observe(main, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["href"],
    });
    return () => watch.disconnect();
  }, [pathname]);

  const shown = here?.path === pathname ? here : null;
  const trail = withBack(trailFor(menus, pathname), shown?.back ?? null);
  if (!trail.length) return null;
  // A tab of a section has the section's own heading: it is not said twice.
  const current = shown && shown.title !== trail[trail.length - 1].label ? shown.title : null;
  return (
    <nav aria-label={label} data-trail className="mb-3 max-md:hidden print:hidden">
      <ol className="text-muted-foreground flex flex-wrap items-center gap-1 text-sm">
        {trail.map((c, i) => (
          <li key={c.label + i} className="flex min-w-0 items-center gap-1">
            {i > 0 ? <ChevronRight className="size-3.5 shrink-0" aria-hidden /> : null}
            {c.href ? (
              <Link
                href={c.href}
                className="hover:text-foreground inline-flex min-h-6 items-center truncate rounded-sm underline-offset-4 hover:underline"
              >
                {c.label}
              </Link>
            ) : (
              <span className="truncate">{c.label}</span>
            )}
          </li>
        ))}
        {current ? (
          <li className="flex min-w-0 items-center gap-1">
            <ChevronRight className="size-3.5 shrink-0" aria-hidden />
            <span aria-current="page" className="text-foreground truncate font-medium">
              {current}
            </span>
          </li>
        ) : null}
      </ol>
    </nav>
  );
}
