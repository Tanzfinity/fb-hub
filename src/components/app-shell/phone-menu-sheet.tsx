"use client";

import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/ui/link";
import { SignOutForm } from "@/components/push/sign-out-form";
import { cn } from "@/lib/utils";
import type { Menu } from "./menu-map";
import { ExternalNote, type NavItem } from "./nav-link";
import { externalProps } from "./shell-values";
import { BackButton, PhoneTitle, SearchButton, type HeaderLink } from "./phone-header";
import { pageIcon, settingsIcon } from "./phone-icon-map";
import {
  backInPhoneMenu,
  closeForThisPage,
  closePhoneMenu,
  type MenuView,
} from "./phone-menu-state";
import { PhoneRow, PhoneRows } from "./phone-rows";
import { PhoneTiles } from "./phone-tiles";
import type { Tile } from "./phone-tiles-shape";
import { ThemeSwitch } from "./theme-switch";

export type MenuSheetLabels = {
  title: string;
  back: string;
  close: string;
  /** Names the tiles for a screen reader. */
  tiles: string;
  /** The link to the settings and the person's account. */
  settings: string;
  profile: string;
  account: string;
  theme: string;
  security: string;
  legal: string;
  newTab: string;
  switchBusiness: string;
  newBusiness: string;
  signOut: string;
};

export type MenuSheetProps = {
  menus: Menu[];
  tiles: Tile[];
  /** One line about each page, by its key; the settings pages by address. */
  lines: Record<string, string>;
  /** The property picker, small, under the title. */
  property: ReactNode;
  search: HeaderLink;
  newMenu?: ReactNode;
  /** Only for people who may open it. */
  assistant?: NavItem;
  /** The settings pages the person may open. */
  settings: NavItem[];
  help?: NavItem;
  name: string;
  /** "Role · Business". */
  roleLine: string;
  profileHref: string;
  showSecurity: boolean;
  organisations: { id: string; name: string; slug: string }[];
  currentOrgId: string;
  labels: MenuSheetLabels;
};

/** A row of the account. */
const ROW =
  "text-foreground flex min-h-12 w-full items-center gap-2 text-left text-base underline-offset-4 hover:underline";
/** A word in the row under the tiles. */
const FOOT =
  "text-accent-text flex min-h-11 items-center text-base font-semibold underline-offset-4 hover:underline";

function Small({ children }: { children: ReactNode }) {
  return (
    <h2 className="border-border text-accent-text mt-4 mb-1.5 border-b pb-2 text-[15px] font-bold">
      {children}
    </h2>
  );
}

/**
 * The manager phone's Menu (owner's pictures, 27/12/2026): it fills the page behind the bottom bar,
 * with its own header. First the 3D tiles, with Manager Assistant and Help under them; an area
 * opens its grouped pages as rows, and Settings the settings and the person's account. A tile on
 * Home opens the same lists. Where it is open lives in the address (phone-menu-state.ts), so the
 * phone's Back button and Escape close it.
 */
export function MenuSheet({
  id,
  view,
  menus,
  tiles,
  lines,
  property,
  search,
  newMenu,
  assistant,
  settings,
  help,
  name,
  roleLine,
  profileHref,
  showSecurity,
  organisations,
  currentOrgId,
  labels,
}: MenuSheetProps & {
  id: string;
  /** What is open; null hides it. */
  view: MenuView | null;
}) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const pathname = usePathname();
  const open = view !== null;
  const shown = menus.find((m) => m.key === view);
  // A link to an area the person does not have shows the tiles.
  const list = shown || view === "settings";

  // From the header (which a demo notice can push down) to the bottom edge: the bar floats over
  // it, with room kept below the last item. The page under it is out of reach and does not scroll.
  useLayoutEffect(() => {
    if (!open) return;
    const header = document.querySelector<HTMLElement>("[data-phone-header]");
    const fit = () => {
      const box = header?.getBoundingClientRect();
      if (panel.current) panel.current.style.top = `${Math.max(0, box?.top ?? 0)}px`;
      // Turned to a wide screen: the menu is not shown there.
      if (!box?.height) closePhoneMenu();
    };
    const behind = [header, document.getElementById("main")];
    const overflow = document.body.style.overflow;
    fit();
    for (const el of behind) el?.setAttribute("inert", "");
    document.body.style.overflow = "hidden";
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("resize", fit);
      for (const el of behind) el?.removeAttribute("inert");
      document.body.style.overflow = overflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // A list that is open inside the menu (New, Search) closes first.
      if (e.key === "Escape" && !panel.current?.querySelector('[aria-expanded="true"]'))
        closePhoneMenu();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // Opening or going into a list moves focus to its title; going back, to what opened it. After a
  // link has changed the page, focus is the page's.
  const before = useRef<{ view: MenuView | null; pathname: string }>({ view: null, pathname });
  useEffect(() => {
    const from = before.current;
    before.current = { view, pathname };
    if (from.view === view) return;
    const tile = (root: ParentNode | null) =>
      root?.querySelector<HTMLElement>(`[data-tile="${from.view}"]`);
    if (view === "tiles" && from.view) (tile(panel.current) ?? title.current)?.focus();
    else if (view) {
      title.current?.focus({ preventScroll: true });
      panel.current?.scrollTo?.(0, 0);
    } else if (from.pathname === pathname)
      (
        tile(document.getElementById("main")) ??
        document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(id)}"]`)
      )?.focus();
  }, [view, pathname, id]);

  return (
    <section
      ref={panel}
      id={id}
      // While it is open it is the page: the one behind it is out of reach.
      role="main"
      hidden={!open}
      aria-labelledby={titleId}
      onClickCapture={closeForThisPage}
      className="bg-background text-foreground fixed inset-x-0 top-0 bottom-0 z-40 scroll-pb-[calc(6.5rem+env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain pb-[calc(7rem+env(safe-area-inset-bottom))] md:hidden print:hidden"
    >
      <div className="bg-background sticky top-0 z-10 flex h-(--app-header-h) items-center gap-2 px-4 min-[401px]:px-6 sm:px-8">
        <BackButton label={list ? labels.back : labels.close} onClick={backInPhoneMenu} />
        <PhoneTitle
          as="h1"
          title={shown?.label ?? (view === "settings" ? labels.settings : labels.title)}
          titleProps={{ id: titleId, ref: title, tabIndex: -1 }}
          property={property}
        />
        {list ? null : <>{newMenu}</>}
        <SearchButton {...search} />
      </div>

      <div className="px-4 pt-2.5 min-[401px]:px-6 sm:px-8">
        {shown ? (
          shown.columns.map((column) => (
            <PhoneRows key={column.key} heading={column.label}>
              {column.pages.map((page) => (
                <li key={page.href}>
                  <PhoneRow
                    page={page}
                    icon={pageIcon(page.page, shown.key)}
                    line={page.page && lines[page.page]}
                    newTab={labels.newTab}
                  />
                </li>
              ))}
            </PhoneRows>
          ))
        ) : view === "settings" ? (
          <>
            {settings.length ? (
              <PhoneRows>
                {settings.map((page) => (
                  <li key={page.href}>
                    <PhoneRow
                      page={page}
                      icon={settingsIcon(page.href)}
                      line={lines[page.href]}
                      newTab={labels.newTab}
                    />
                  </li>
                ))}
              </PhoneRows>
            ) : null}
            <section>
              <Small>{labels.account}</Small>
              <p className="pt-2 text-base font-semibold break-words">{name}</p>
              <p className="text-muted-foreground pb-1 text-sm break-words">{roleLine}</p>
              <Link href={profileHref} className={ROW}>
                {labels.profile}
              </Link>
              <div className="flex min-h-12 items-center gap-3">
                <span className="text-base">{labels.theme}</span>
                <ThemeSwitch className="flex-1" />
              </div>
              {showSecurity ? (
                <Link href="/account/security" className={ROW}>
                  {labels.security}
                </Link>
              ) : null}
              <Link href="/legal" target="_blank" rel="noopener" className={ROW}>
                {labels.legal}
                <span className="sr-only"> {labels.newTab}</span>
              </Link>
            </section>
            <section>
              <Small>{labels.switchBusiness}</Small>
              <ul>
                {organisations.map((org) => (
                  <li key={org.id}>
                    <Link
                      href={`/app/${org.slug}`}
                      aria-current={org.id === currentOrgId ? "true" : undefined}
                      className={cn(ROW, "aria-[current=true]:font-bold")}
                    >
                      <span className="min-w-0 truncate">{org.name}</span>
                    </Link>
                  </li>
                ))}
                <li>
                  <Link href="/onboarding" className={ROW}>
                    {labels.newBusiness}
                  </Link>
                </li>
              </ul>
            </section>
            <SignOutForm>
              <button
                type="submit"
                className={cn(ROW, "border-border mt-2 border-t font-semibold")}
              >
                {labels.signOut}
              </button>
            </SignOutForm>
          </>
        ) : (
          <>
            <PhoneTiles tiles={tiles} label={labels.tiles} />
            <div className="mt-3.5 flex flex-wrap justify-between gap-x-4">
              {assistant ? (
                <Link href={assistant.href} className={FOOT}>
                  {assistant.label}
                </Link>
              ) : null}
              {help ? (
                <Link href={help.href} {...externalProps(help)} className={FOOT}>
                  {help.label}
                  <ExternalNote item={help} newTab={labels.newTab} />
                </Link>
              ) : null}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
