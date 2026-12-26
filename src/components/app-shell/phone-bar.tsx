"use client";

import { useCallback, useId, useState } from "react";
import { ItemCount } from "./live-badge";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { NavIcon, type NavItem } from "./nav-link";
import { isNavItemActive } from "./nav-model";
import { activePhoneTab } from "./phone-tabs";
import { MenuSheet, type MenuSheetProps } from "./phone-menu-sheet";

/**
 * The phone bottom bar (below 768 px): the tabs from `phoneTabs` on one floating capsule of clear
 * glass, like the iPhone's own tab bar (owner, 26/12/2026). Each tab is its icon, with any count
 * on the corner, over its name; the open one sits in a glass pill. Managers and staff look the
 * same. The glass is `.phone-glass` in globals.css. The bar is 4 rem high and ends 4.75 rem from
 * the bottom edge (or 4 rem above the home indicator); the page is padded by more than that (see
 * MainColumn), so it never covers the end of a page.
 */
export function PhoneTabBar({
  tabs,
  label,
  menu,
}: {
  tabs: NavItem[];
  label: string;
  /**
   * Managers: the Menu tab opens this sheet. The tab keeps its link to /more, so it still works
   * before JavaScript loads. Staff have no sheet.
   */
  menu?: MenuSheetProps;
}) {
  const pathname = usePathname();
  const sheetId = useId();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  // Close the sheet once one of its links has navigated.
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(false);
  }
  const last = tabs.length - 1;
  const here = activePhoneTab(tabs, pathname);
  // While the menu is open, Menu is the lit tab.
  const lit = menu && open ? last : here;
  // "page" when the tab is the page shown (or holds it, like Rota's pages); "true" when Menu
  // only stands for the section of a page without a tab of its own.
  const current = here < 0 ? undefined : isNavItemActive(tabs[here], pathname) ? "page" : "true";
  return (
    <>
      <nav
        data-bottom-bar
        aria-label={label}
        className="phone-glass fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 mx-auto max-w-lg rounded-full md:hidden print:hidden"
      >
        <ul className="flex h-16 items-stretch p-1">
          {tabs.map((tab, i) => (
            <li key={tab.href} className="flex min-w-0 flex-1">
              <Link
                href={tab.href}
                aria-current={i === here ? current : undefined}
                {...(menu && i === last
                  ? {
                      "aria-controls": sheetId,
                      "aria-expanded": open,
                      onClick: (e: React.MouseEvent) => {
                        e.preventDefault();
                        setOpen((o) => !o);
                      },
                    }
                  : {})}
                className={cn(
                  "text-foreground flex min-h-11 w-full min-w-11 flex-col items-center justify-center gap-0.5 rounded-full transition-transform duration-150 focus-visible:outline-offset-[-3px] motion-safe:active:scale-94",
                  i === lit ? "phone-glass-pill font-bold" : "font-semibold",
                )}
              >
                <TabFace tab={tab} />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {menu ? <MenuSheet {...menu} id={sheetId} open={open} onClose={close} /> : null}
    </>
  );
}

/**
 * A tab's icon, with any count on its corner, over its name. Both grow with the reader's text size
 * only as far as a quarter of the narrowest phone allows, so nothing is cut off.
 */
function TabFace({ tab }: { tab: NavItem }) {
  return (
    <>
      <span className="relative">
        <NavIcon name={tab.icon} className="size-[min(1.5rem,7.5vw)]" />
        <ItemCount item={tab}>
          {(n) => (
            <CountPill count={n} corner className="-top-1 left-2/3 min-w-[18px] leading-[18px]" />
          )}
        </ItemCount>
      </span>
      <span className="text-[min(0.6875rem,3.75vw)] leading-[1.25] whitespace-nowrap">
        {tab.label}
        <ItemCount item={tab}>
          {(n) => (n ? <span className="sr-only"> ({n})</span> : null)}
        </ItemCount>
      </span>
    </>
  );
}
