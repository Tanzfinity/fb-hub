"use client";

import { useEffect, useId } from "react";
import { ItemCount } from "./live-badge";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { NavIcon, type NavItem } from "./nav-link";
import { isNavItemActive } from "./nav-model";
import { activePhoneTab } from "./phone-tabs";
import { MenuSheet, type MenuSheetProps } from "./phone-menu-sheet";
import {
  closeForThisPage,
  isSecondTap,
  opensElsewhere,
  toggleMenuTab,
  usePhoneMenu,
} from "./phone-menu-state";

/**
 * The phone bottom bar (below 768 px): the tabs from `phoneTabs` on one floating capsule (owner's
 * pictures, 27/12/2026). Each tab is its icon, with any count on the corner, over its name; the
 * open one is plum (`.phone-capsule` and `.phone-tab-open` in globals.css). Managers and staff look
 * the same. The bar is 4 rem high and ends 4.75 rem from the bottom edge (or 4 rem above the home
 * indicator); the page is padded by more than that (see MainColumn), so it never covers its end.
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
  const view = usePhoneMenu();
  const open = Boolean(menu && view);
  const hasMenu = Boolean(menu);
  useEffect(() => {
    if (!hasMenu) return;
    const onTap = (e: MouseEvent) => {
      if (!isSecondTap(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("click", onTap, true);
    return () => window.removeEventListener("click", onTap, true);
  }, [hasMenu]);
  const last = tabs.length - 1;
  const here = activePhoneTab(tabs, pathname);
  // While the menu is open, Menu is the lit tab.
  const lit = open ? last : here;
  // "page" when the tab is the page shown (or holds it, like Rota's pages); "true" when Menu
  // only stands for the section of a page without a tab of its own.
  const current = here < 0 ? undefined : isNavItemActive(tabs[here], pathname) ? "page" : "true";
  return (
    <>
      <nav
        data-bottom-bar
        aria-label={label}
        onClickCapture={open ? closeForThisPage : undefined}
        className={cn(
          "phone-capsule fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] mx-auto max-w-lg rounded-full md:hidden print:hidden",
          // Over the open menu; otherwise under the header, whose lists can reach down here.
          open ? "z-50" : "z-20",
        )}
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
                      "data-opens-menu": "",
                      onClick: (e: React.MouseEvent) => {
                        if (opensElsewhere(e)) return;
                        e.preventDefault();
                        toggleMenuTab(view);
                      },
                    }
                  : {})}
                className={cn(
                  "flex min-h-11 w-full min-w-11 flex-col items-center justify-center gap-0.5 rounded-full font-semibold transition-transform duration-150 focus-visible:outline-offset-[-3px] motion-safe:active:scale-94",
                  i === lit ? "phone-tab-open" : "text-muted-foreground",
                )}
              >
                <TabFace tab={tab} />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {/* The page fades out behind the bar on the first page and in the menu; other pages can have
          buttons of their own down there. */}
      {open || pathname === tabs[0]?.href ? (
        <div
          aria-hidden
          className={cn(
            "to-background pointer-events-none fixed inset-x-0 bottom-0 h-26 bg-linear-to-b from-transparent to-78% md:hidden print:hidden",
            open ? "z-[45]" : "z-10",
          )}
        />
      ) : null}
      {menu ? <MenuSheet {...menu} id={sheetId} view={view} /> : null}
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
      <span className="text-[min(0.75rem,3.75vw)] leading-[1.25] whitespace-nowrap">
        {tab.label}
        <ItemCount item={tab}>
          {(n) => (n ? <span className="sr-only"> ({n})</span> : null)}
        </ItemCount>
      </span>
    </>
  );
}
