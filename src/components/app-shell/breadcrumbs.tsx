"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import Link from "@/components/ui/link";
import { trailFor } from "./breadcrumb-trail";
import type { Menu } from "./menu-map";

/**
 * Menu › Section › this page, above pages that are not in the menus themselves (Phase A3). The trail
 * comes from the menu; the last step is the page's own heading, read once the page shows, so
 * the detail pages need no edits. On a phone the page's own "back" link takes its place (globals.css).
 */
export function Breadcrumbs({ menus, label }: { menus: Menu[]; label: string }) {
  const pathname = usePathname();
  const trail = trailFor(menus, pathname);
  const [here, setHere] = useState<{ path: string; title: string } | null>(null);

  useEffect(() => {
    // The heading may arrive after the address changes (the loading screen shows first), so
    // watch the page until it does.
    const main = document.querySelector("main");
    const read = () => {
      const title = main?.querySelector("h1")?.textContent?.trim();
      if (!title) return false;
      setHere({ path: pathname, title });
      return true;
    };
    if (!main || read()) return;
    const watch = new MutationObserver(() => {
      if (read()) watch.disconnect();
    });
    watch.observe(main, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [pathname]);

  if (!trail.length) return null;
  // A tab of a section has the section's own heading: it is not said twice.
  const current =
    here?.path === pathname && here.title !== trail[trail.length - 1].label ? here.title : null;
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
