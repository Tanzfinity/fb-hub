"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { menuButtonProps, panelId, useHeaderMenu } from "./header-menu";
import { ItemCount } from "./live-badge";
import { menuFor, openMenuKey, type Menu } from "./menu-map";
import { ExternalNote, type NavItem } from "./nav-link";
import { externalProps } from "./shell-values";
import { isNavItemActive } from "./nav-model";

export type MenuBarLabels = {
  bar: string;
  allPages: string;
  /** The one button that holds everything below 1024 px. */
  menu: string;
  pinned: string;
  settings: string;
  newTab: string;
};

/** A word in the row, 48 px high, with a 3 px line as wide as the word under the open one. */
const word = (marked: boolean) =>
  cn(
    "flex h-12 items-center text-base whitespace-nowrap focus-visible:outline-offset-[-3px]",
    marked
      ? "font-bold shadow-[inset_0_-3px_var(--header-foreground)]"
      : "font-medium hover:underline hover:underline-offset-4",
  );

/**
 * The header's second row (design 2026-12-23, section 4): Home, the person's menus as words, and
 * All pages on the right. A menu opens as a full-width panel of words in columns; one is open at
 * a time (header-menu-state.ts). Below 1024 px the row is one Menu button with every page.
 */
export function MenuBar({
  home,
  menus,
  settings,
  pins,
  labels,
  pinsEditor,
  aside,
  initialOpen,
}: {
  home: NavItem;
  menus: Menu[];
  settings: NavItem[];
  pins: NavItem[];
  labels: MenuBarLabels;
  /** "Customise pins", beside the pinned pages. */
  pinsEditor?: ReactNode;
  /** Shown beside the Menu button below 1024 px, where the first row has no room for it. */
  aside?: ReactNode;
  /** Tests only: render with this panel open. */
  initialOpen?: string;
}) {
  const pathname = usePathname();
  const current = menuFor(menus, pathname);
  const openMenu = openMenuKey(menus, pathname);
  const atHome = isNavItemActive(home, pathname);
  const { otherOpen } = useHeaderMenu("home");
  const everything = (close: () => void) => (
    <AllPages
      {...{ menus, settings, pins, labels, pinsEditor, current: current?.page.href }}
      close={close}
    />
  );
  return (
    <nav aria-label={labels.bar} className="border-header-foreground/20 border-t px-8">
      <ul className="flex items-center gap-x-3 max-lg:hidden xl:gap-x-[30px]">
        <li>
          <Link
            href={home.href}
            aria-current={atHome ? "page" : undefined}
            className={word(atHome && !otherOpen)}
          >
            {home.label}
          </Link>
        </li>
        {menus.map((menu) => (
          <MenuButton
            as="li"
            key={menu.key}
            id={menu.key}
            label={menu.label}
            current={openMenu === menu.key}
            initialOpen={initialOpen === menu.key}
          >
            {(close) => (
              <div className="flex flex-wrap gap-x-10 gap-y-6">
                {menu.columns.map((column) => (
                  <Column
                    key={column.key}
                    label={column.label}
                    pages={column.pages}
                    current={current?.page.href}
                    close={close}
                  />
                ))}
              </div>
            )}
          </MenuButton>
        ))}
        <MenuButton
          as="li"
          id="all-pages"
          label={labels.allPages}
          initialOpen={initialOpen === "all-pages"}
          className="ml-auto"
        >
          {everything}
        </MenuButton>
      </ul>
      <div className="flex items-center justify-between lg:hidden">
        <MenuButton
          id="menu"
          label={labels.menu}
          initialOpen={initialOpen === "menu"}
          className="lg:hidden"
        >
          {everything}
        </MenuButton>
        {aside}
      </div>
    </nav>
  );
}

/** One word with its panel. The panel hangs from the header, across its whole width. */
function MenuButton({
  as: Tag = "div",
  id,
  label,
  current = false,
  initialOpen,
  className,
  children,
}: {
  as?: "li" | "div";
  id: string;
  label: string;
  current?: boolean;
  initialOpen?: boolean;
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const { open, otherOpen, toggle, close } = useHeaderMenu(id, initialOpen);
  return (
    <Tag
      data-header-menu-root={id}
      className={className}
      onBlur={(e) => {
        // Tab went past the panel's last link.
        if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) close();
      }}
    >
      <button
        {...menuButtonProps(id, open)}
        aria-current={current ? "true" : undefined}
        onClick={toggle}
        className={word(open || (current && !otherOpen))}
      >
        {label}
      </button>
      {open ? (
        <div
          id={panelId(id)}
          className="bg-surface text-foreground absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-8rem)] overflow-y-auto px-8 pt-6 pb-[26px] shadow-[0_24px_40px_-24px_rgb(0_0_0/0.5)]"
        >
          {children(close)}
        </div>
      ) : null}
    </Tag>
  );
}

function Column({
  label,
  pages,
  current,
  close,
  newTab,
}: {
  label: string | null;
  pages: NavItem[];
  current?: string;
  close: () => void;
  newTab?: string;
}) {
  return (
    <div className="w-[230px] max-w-full min-w-0">
      {label ? (
        <h3 className="border-border text-accent-text mb-1.5 border-b pb-2 text-[15px] leading-[1.45] font-bold">
          {label}
        </h3>
      ) : null}
      <ul>
        {pages.map((page) => (
          <li key={page.href}>
            <Link
              href={page.href}
              onClick={close}
              {...externalProps(page)}
              aria-current={page.href === current ? "page" : undefined}
              className="flex min-h-10 items-center gap-2 text-base underline-offset-4 hover:underline aria-[current=page]:font-bold"
            >
              {page.label}
              <ExternalNote item={page} newTab={newTab} />
              <ItemCount item={page}>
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
    </div>
  );
}

/** Every page: the person's pins, each menu, then the business settings and Help. */
function AllPages({
  menus,
  settings,
  pins,
  labels,
  pinsEditor,
  current,
  close,
}: {
  menus: Menu[];
  settings: NavItem[];
  pins: NavItem[];
  labels: MenuBarLabels;
  pinsEditor?: ReactNode;
  current?: string;
  close: () => void;
}) {
  const heading = "text-base font-bold";
  return (
    <div className="gap-x-8 md:columns-3 xl:columns-4">
      <section className="mb-6 break-inside-avoid">
        <div className="flex min-h-11 items-center justify-between gap-2">
          <h2 className={heading}>{labels.pinned}</h2>
          {pinsEditor}
        </div>
        <Column label={null} pages={pins} current={current} close={close} />
      </section>
      {menus.map((menu) => (
        <section key={menu.key} className="mb-6">
          <h2 className={cn(heading, "break-after-avoid pb-1")}>{menu.label}</h2>
          <div className="grid gap-3">
            {menu.columns.map((column) => (
              <div key={column.key} className="break-inside-avoid">
                <Column label={column.label} pages={column.pages} current={current} close={close} />
              </div>
            ))}
          </div>
        </section>
      ))}
      <section className="mb-6 break-inside-avoid">
        <h2 className={cn(heading, "pb-1")}>{labels.settings}</h2>
        <Column label={null} pages={settings} close={close} newTab={labels.newTab} />
      </section>
    </div>
  );
}
