"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { menuButtonProps, panelId, useHeaderMenu } from "./header-menu";
import { ItemCount } from "./live-badge";
import { menuFor, type Menu } from "./menu-map";
import { ExternalNote, externalProps, type NavItem } from "./nav-link";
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

/** A word in the row: 44 px or more to press, with a 3 px line under the open or current one. */
const word = (marked: boolean) =>
  cn(
    "flex h-12 items-center px-2.5 text-[15px] whitespace-nowrap focus-visible:outline-offset-[-3px] xl:px-3.5",
    marked
      ? "font-bold shadow-[inset_0_-3px_var(--accent-text)]"
      : "font-semibold hover:shadow-[inset_0_-3px_var(--border)]",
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
  const atHome = isNavItemActive(home, pathname);
  const everything = (close: () => void) => (
    <AllPages
      {...{ menus, settings, pins, labels, pinsEditor, current: current?.page.href }}
      close={close}
    />
  );
  return (
    <nav aria-label={labels.bar}>
      <ul className="flex items-center max-lg:hidden">
        <li>
          <Link
            href={home.href}
            aria-current={atHome ? "page" : undefined}
            className={cn(word(atHome), "-ml-2.5 xl:-ml-3.5")}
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
            current={current?.menu.key === menu.key}
            initialOpen={initialOpen === menu.key}
          >
            {(close) => (
              <div className="grid gap-x-8 gap-y-5 md:grid-cols-3 xl:grid-cols-4">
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
          buttonClassName="-mr-2.5 xl:-mr-3.5"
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
          buttonClassName="-ml-2.5"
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
  buttonClassName,
  children,
}: {
  as?: "li" | "div";
  id: string;
  label: string;
  current?: boolean;
  initialOpen?: boolean;
  className?: string;
  buttonClassName?: string;
  children: (close: () => void) => ReactNode;
}) {
  const { open, toggle, close } = useHeaderMenu(id, initialOpen);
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
        className={cn(word(current || open), buttonClassName)}
      >
        {label}
      </button>
      {open ? (
        <div
          id={panelId(id)}
          className="bg-surface text-foreground border-border absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-8rem)] overflow-y-auto border-y px-4 py-6 shadow-lg sm:px-8"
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
    <div className="min-w-0">
      {label ? <h3 className="text-muted-foreground pb-1 text-sm font-semibold">{label}</h3> : null}
      <ul>
        {pages.map((page) => (
          <li key={page.href}>
            <Link
              href={page.href}
              onClick={close}
              {...externalProps(page)}
              aria-current={page.href === current ? "page" : undefined}
              className="flex min-h-11 items-center gap-2 text-[15px] underline-offset-4 hover:underline aria-[current=page]:font-bold"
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
