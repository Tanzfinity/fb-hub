"use client";

import { ItemCount } from "./live-badge";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { NavIcon, type NavItem } from "./nav-link";
import { isNavItemActive } from "./nav-model";
import { activePhoneTab } from "./phone-tabs";

/**
 * The phone bottom bar (below 768 px): up to five tabs from `phoneTabs`, flush with the bottom
 * edge and clear of the home indicator. The current tab is teal with its own foreground (white
 * in light mode, navy on the brighter dark-mode teal). The page is padded by the bar's height
 * plus the safe area (see AppShell), so the bar never covers content.
 */
export function PhoneTabBar({ tabs, label }: { tabs: NavItem[]; label: string }) {
  const pathname = usePathname();
  const lit = activePhoneTab(tabs, pathname);
  // "page" when the tab is the page shown (or holds it, like Briefing's pages); "true" when More
  // only stands for the section of a page without a tab of its own.
  const current = lit < 0 ? undefined : isNavItemActive(tabs[lit], pathname) ? "page" : "true";
  return (
    <nav
      data-bottom-bar
      aria-label={label}
      className="bg-sidebar crystal-glass crystal-glass-top text-sidebar-foreground fixed inset-x-0 bottom-0 z-20 pb-[env(safe-area-inset-bottom)] [--ring:var(--accent)] md:hidden print:hidden"
    >
      <ul className="flex h-[4.5rem] items-stretch gap-1 px-2 py-1.5">
        {tabs.map((tab, i) => (
          <li key={tab.href} className="flex min-w-0 flex-1">
            <Link
              href={tab.href}
              aria-current={i === lit ? current : undefined}
              className={cn(
                "flex min-h-11 w-full min-w-11 flex-col items-center justify-center gap-1 rounded-2xl px-0.5 transition-colors",
                i === lit
                  ? "bg-sidebar-active text-sidebar-active-foreground font-bold"
                  : "text-sidebar-muted hover:text-sidebar-foreground font-semibold",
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
    </nav>
  );
}
