"use client";

import { useCallback, useId, useState } from "react";
import { ItemCount } from "./live-badge";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { CountPill, countText } from "./count-pill";
import { NavIcon, type NavItem } from "./nav-link";
import { isNavItemActive } from "./nav-model";
import { activePhoneTab } from "./phone-tabs";
import { MenuSheet, type MenuSheetProps } from "./phone-menu-sheet";

/**
 * The phone bottom bar (below 768 px): the tabs from `phoneTabs`, flush with the bottom edge and
 * clear of the home indicator. Managers' tabs are words, 56 px high, with a 3 px line over the
 * open one (design 2026-12-23); staff keep their icons. The page is padded by the bar's height
 * plus the safe area (see MainColumn), so the bar never covers content.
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
        className="bg-surface border-border fixed inset-x-0 bottom-0 z-20 border-t pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden print:hidden"
      >
        <ul className={cn("flex items-stretch px-2", menu ? "h-14" : "h-[4.5rem] gap-1 py-1.5")}>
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
                  "flex min-h-11 w-full min-w-11 items-center justify-center px-0.5 transition-colors",
                  menu
                    ? cn(
                        "gap-[5px] text-base whitespace-nowrap focus-visible:outline-offset-[-3px] max-[359px]:text-sm",
                        i === lit
                          ? "text-foreground font-bold shadow-[inset_0_3px_var(--accent-text)]"
                          : "text-muted-foreground font-medium",
                      )
                    : cn(
                        "flex-col gap-1 rounded-2xl",
                        i === lit
                          ? // Filled with the band gradient (landing style, board APP5): white stays 4.5:1.
                            "bg-(image:--band) font-bold text-white"
                          : "text-muted-foreground hover:text-foreground font-semibold",
                      ),
                )}
              >
                {menu ? (
                  <>
                    {tab.label}
                    <ItemCount item={tab}>
                      {(n) => (
                        <>
                          {n ? <span className="sr-only"> ({n})</span> : null}
                          {n ? (
                            <b aria-hidden className="text-danger tabular-nums">
                              {countText(n)}
                            </b>
                          ) : null}
                        </>
                      )}
                    </ItemCount>
                  </>
                ) : (
                  <IconTab tab={tab} />
                )}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {menu ? <MenuSheet {...menu} id={sheetId} open={open} onClose={close} /> : null}
    </>
  );
}

/** A staff tab: its icon, with any count on the corner, over its name. */
function IconTab({ tab }: { tab: NavItem }) {
  return (
    <>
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
    </>
  );
}
