"use client";

import { useId, useState } from "react";
import { ItemCount } from "./live-badge";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { NavIcon, type NavItem } from "./nav-link";
import { isNavItemActive } from "./nav-model";
import { activePhoneTab } from "./phone-tabs";
import { MoreSheet, type MoreSheetProps } from "./phone-more-sheet";

/**
 * The phone bottom bar (below 768 px): up to five tabs from `phoneTabs`, flush with the bottom
 * edge and clear of the home indicator. Light, as the approved phone board (12/12/2026): the
 * current tab sits in a pale blue pill with blue text. The page is padded by the bar's height
 * plus the safe area (see AppShell), so the bar never covers content.
 */
export function PhoneTabBar({
  tabs,
  label,
  more,
}: {
  tabs: NavItem[];
  label: string;
  /**
   * Managers: the More tab opens this sheet (approved board, 12/12/2026). The tab keeps its link
   * to /more, so it still works before JavaScript loads. Staff have no sheet.
   */
  more?: MoreSheetProps;
}) {
  const pathname = usePathname();
  const sheetId = useId();
  const [open, setOpen] = useState(false);
  // Close the sheet once one of its links has navigated.
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(false);
  }
  const moreIndex = tabs.length - 1;
  const lit = activePhoneTab(tabs, pathname);
  // "page" when the tab is the page shown (or holds it, like Briefing's pages); "true" when More
  // only stands for the section of a page without a tab of its own.
  const current = lit < 0 ? undefined : isNavItemActive(tabs[lit], pathname) ? "page" : "true";
  return (
    <nav
      data-bottom-bar
      aria-label={label}
      className="bg-surface border-border fixed inset-x-0 bottom-0 z-20 border-t pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
    >
      <ul className="flex h-[4.5rem] items-stretch gap-1 px-2 py-1.5">
        {tabs.map((tab, i) => (
          <li key={tab.href} className="flex min-w-0 flex-1">
            <Link
              href={tab.href}
              aria-current={i === lit ? current : undefined}
              {...(more && i === moreIndex
                ? {
                    "aria-haspopup": "dialog" as const,
                    "aria-controls": sheetId,
                    "aria-expanded": open,
                    onClick: (e: React.MouseEvent) => {
                      e.preventDefault();
                      setOpen(true);
                    },
                  }
                : {})}
              className={cn(
                "flex min-h-11 w-full min-w-11 flex-col items-center justify-center gap-1 rounded-2xl px-0.5 transition-colors",
                i === lit
                  ? // Filled with the band gradient (landing style, board APP5): white stays 4.5:1.
                    "bg-(image:--band) font-bold text-white"
                  : "text-muted-foreground hover:text-foreground font-semibold",
              )}
            >
              <span className="relative">
                <NavIcon name={tab.icon} className="size-5" />
                <ItemCount item={tab}>
                  {(n) => <CountPill count={n} corner className="-top-2 -right-3.5" />}
                </ItemCount>
              </span>
              <span className="line-clamp-2 max-w-full text-center text-[11px] leading-[13px] min-[400px]:text-xs min-[400px]:leading-[15px]">
                {tab.label}
                <ItemCount item={tab}>
                  {(n) => (n ? <span className="sr-only"> ({n})</span> : null)}
                </ItemCount>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {more ? (
        <MoreSheet {...more} id={sheetId} open={open} onClose={() => setOpen(false)} />
      ) : null}
    </nav>
  );
}
