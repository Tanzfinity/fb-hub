"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "@/components/ui/link";
import { SignOutForm } from "@/components/push/sign-out-form";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { ItemCount } from "./live-badge";
import type { Menu, MenuKey } from "./menu-map";
import { ExternalNote, externalProps, type NavItem } from "./nav-link";
import { ThemeSwitch } from "./theme-switch";

export type MenuSheetLabels = {
  title: string;
  /** "Back to menu" */
  back: string;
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
  allPages: NavItem;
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

type View = MenuKey | "settings";

/** A page inside an area or the settings. */
const ROW =
  "text-foreground flex min-h-12 w-full items-center gap-2 text-left text-base underline-offset-4 hover:underline";
/** A word in the row under the areas. */
const FOOT =
  "text-accent-text flex min-h-11 items-center text-base font-semibold underline-offset-4 hover:underline";

function PageRow({ page, newTab }: { page: NavItem; newTab: string }) {
  return (
    <Link href={page.href} {...externalProps(page)} className={ROW}>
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
  );
}

function Small({ children }: { children: ReactNode }) {
  return (
    <h3 className="border-border text-accent-text mt-4 mb-1.5 border-b pb-2 text-[15px] font-bold">
      {children}
    </h3>
  );
}

/**
 * The manager phone's Menu (the owner's picture): it fills the page below the header, behind
 * the bottom bar, with the areas as large words, then All pages, Settings and Help in a row and Manager Assistant.
 * An area opens its grouped pages, and Settings the settings and the person's account, each with
 * "Back to menu". Menu again, another tab or Escape closes it.
 */
export function MenuSheet({
  id,
  open,
  onClose,
  menus,
  allPages,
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
  initialView = null,
}: MenuSheetProps & {
  id: string;
  open: boolean;
  onClose: () => void;
  /** Tests only: render with this view open. */
  initialView?: View | null;
}) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [view, setView] = useState<View | null>(initialView);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    // Each opening starts at the list of areas.
    if (open) setView(null);
  }
  const shown = menus.find((m) => m.key === view);

  // From the header (which a demo notice can push down) to the bottom edge: the glass bar floats
  // over it, with room kept below the last item. The page under it is out of reach and does not scroll while the menu is open.
  useLayoutEffect(() => {
    if (!open) return;
    const fit = () => {
      const header = document.querySelector("[data-phone-header]")?.getBoundingClientRect();
      if (!panel.current) return;
      panel.current.style.top = `${header?.bottom ?? 0}px`;
      // Turned to a wide screen: the menu is not shown there.
      if (!header?.height) onClose();
    };
    const page = document.getElementById("main");
    const overflow = document.body.style.overflow;
    fit();
    page?.setAttribute("inert", "");
    document.body.style.overflow = "hidden";
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("resize", fit);
      page?.removeAttribute("inert");
      document.body.style.overflow = overflow;
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    title.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      onClose();
      document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(id)}"]`)?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, id]);

  // Going into a view moves focus to "Back to menu"; coming back, to the word that opened it.
  const back = useRef<HTMLButtonElement>(null);
  const cameFrom = useRef<View | null>(null);
  useEffect(() => {
    if (view) {
      back.current?.focus();
      panel.current?.scrollTo?.(0, 0);
    } else if (cameFrom.current)
      panel.current?.querySelector<HTMLElement>(`[data-area="${cameFrom.current}"]`)?.focus();
    cameFrom.current = view;
  }, [view]);

  return (
    <section
      ref={panel}
      id={id}
      hidden={!open}
      aria-labelledby={titleId}
      className="bg-background text-foreground fixed inset-x-0 top-(--app-header-h) bottom-0 z-10 scroll-pb-[calc(5.5rem+env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain px-[22px] pt-[18px] pb-[calc(6rem+env(safe-area-inset-bottom))] md:hidden print:hidden"
    >
      <h2
        id={titleId}
        ref={title}
        tabIndex={-1}
        className="mb-2 text-[26px] leading-[1.45] font-bold tracking-[-0.02em] outline-none"
      >
        {shown?.label ?? (view === "settings" ? labels.settings : labels.title)}
      </h2>

      {view ? (
        <button ref={back} type="button" onClick={() => setView(null)} className={FOOT}>
          {labels.back}
        </button>
      ) : null}

      {shown ? (
        shown.columns.map((column) => (
          <section key={column.key}>
            {column.label ? <Small>{column.label}</Small> : null}
            <ul>
              {column.pages.map((page) => (
                <li key={page.href}>
                  <PageRow page={page} newTab={labels.newTab} />
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : view === "settings" ? (
        <>
          <ul>
            {settings.map((page) => (
              <li key={page.href}>
                <PageRow page={page} newTab={labels.newTab} />
              </li>
            ))}
          </ul>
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
            <button type="submit" className={cn(ROW, "border-border mt-2 border-t font-semibold")}>
              {labels.signOut}
            </button>
          </SignOutForm>
        </>
      ) : (
        <>
          <ul>
            {menus.map((menu) => (
              <li key={menu.key}>
                <button
                  type="button"
                  data-area={menu.key}
                  onClick={() => setView(menu.key)}
                  className="border-border flex min-h-[59px] w-full items-center border-b text-left text-xl font-semibold"
                >
                  {menu.label}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3.5 flex flex-wrap justify-between gap-x-4">
            <Link href={allPages.href} className={FOOT}>
              {allPages.label}
            </Link>
            <button
              type="button"
              data-area="settings"
              onClick={() => setView("settings")}
              className={FOOT}
            >
              {labels.settings}
            </button>
            {help ? (
              <Link href={help.href} {...externalProps(help)} className={FOOT}>
                {help.label}
                <span className="sr-only"> {labels.newTab}</span>
              </Link>
            ) : null}
          </div>
          {assistant ? (
            <Link href={assistant.href} className={FOOT}>
              {assistant.label}
            </Link>
          ) : null}
        </>
      )}
    </section>
  );
}
