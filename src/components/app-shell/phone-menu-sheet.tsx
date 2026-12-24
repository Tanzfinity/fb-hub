"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import Link from "@/components/ui/link";
import { SignOutForm } from "@/components/push/sign-out-form";
import { cn } from "@/lib/utils";
import { BottomSheet } from "./bottom-sheet";
import { CountPill } from "./count-pill";
import { ItemCount } from "./live-badge";
import type { Menu, MenuKey } from "./menu-map";
import { ExternalNote, externalProps, type NavItem } from "./nav-link";
import { ThemeSwitch } from "./theme-switch";

export type MenuSheetLabels = {
  title: string;
  /** "Back to menu" */
  back: string;
  close: string;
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
  /** Manager Assistant, All pages, the settings and Help, each only when permitted. */
  more: NavItem[];
  name: string;
  /** "Role · Business". */
  roleLine: string;
  profileHref: string;
  showSecurity: boolean;
  organisations: { id: string; name: string; slug: string }[];
  currentOrgId: string;
  labels: MenuSheetLabels;
};

const ROW =
  "text-foreground flex min-h-12 w-full items-center gap-2 px-2 text-left text-base underline-offset-4 hover:underline";

function PageRow({ page, newTab, bold }: { page: NavItem; newTab: string; bold?: boolean }) {
  return (
    <Link href={page.href} {...externalProps(page)} className={cn(ROW, bold && "font-semibold")}>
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
  return <h3 className="text-muted-foreground px-2 pt-4 pb-1 text-sm font-semibold">{children}</h3>;
}

const Line = () => <div aria-hidden className="bg-border mx-2 my-2 h-px" />;

/**
 * The manager phone's Menu (design 2026-12-23, section 4): a plain list of areas; each opens its
 * grouped pages with "Back to menu". Manager Assistant, All pages, Settings and Help follow, then
 * the person's account. A modal <dialog>: Escape, Close and a tap on the dimmed page close it.
 */
export function MenuSheet({
  id,
  open,
  onClose,
  menus,
  more,
  name,
  roleLine,
  profileHref,
  showSecurity,
  organisations,
  currentOrgId,
  labels,
  initialArea = null,
}: MenuSheetProps & {
  id: string;
  open: boolean;
  onClose: () => void;
  /** Tests only: render with this area open. */
  initialArea?: MenuKey | null;
}) {
  const titleId = useId();
  const [area, setArea] = useState<MenuKey | null>(initialArea);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    // Each opening starts at the list of areas.
    if (open) setArea(null);
  }
  const shown = menus.find((m) => m.key === area);
  // Going into an area moves focus to "Back to menu"; coming back, to that area's row.
  const back = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const cameFrom = useRef<MenuKey | null>(null);
  useEffect(() => {
    if (area) back.current?.focus();
    else if (cameFrom.current)
      list.current?.querySelector<HTMLElement>(`[data-area="${cameFrom.current}"]`)?.focus();
    cameFrom.current = area;
  }, [area]);

  return (
    <BottomSheet id={id} open={open} onClose={onClose} labelledBy={titleId}>
      <div className="flex min-h-11 items-center justify-between gap-3 px-2">
        <h2 id={titleId} className="min-w-0 text-lg font-bold">
          {shown?.label ?? labels.title}
        </h2>
        <button
          type="button"
          aria-label={labels.close}
          onClick={onClose}
          className="text-foreground -mr-2 flex size-11 shrink-0 items-center justify-center rounded-(--radius-button)"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>

      {shown ? (
        <>
          <button
            ref={back}
            type="button"
            onClick={() => setArea(null)}
            className="text-accent-text flex min-h-11 items-center px-2 text-[15px] font-semibold underline underline-offset-4"
          >
            {labels.back}
          </button>
          {shown.columns.map((column) => (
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
          ))}
        </>
      ) : (
        <>
          <ul ref={list}>
            {menus.map((menu) => (
              <li key={menu.key}>
                <button
                  type="button"
                  data-area={menu.key}
                  onClick={() => setArea(menu.key)}
                  className={cn(ROW, "font-semibold")}
                >
                  {menu.label}
                </button>
              </li>
            ))}
          </ul>
          <Line />
          <ul>
            {more.map((page) => (
              <li key={page.href}>
                <PageRow page={page} newTab={labels.newTab} />
              </li>
            ))}
          </ul>
          <Line />
          <section>
            <Small>{labels.account}</Small>
            <p className="px-2 text-base font-semibold break-words">{name}</p>
            <p className="text-muted-foreground px-2 pb-1 text-sm break-words">{roleLine}</p>
            <Link href={profileHref} className={ROW}>
              {labels.profile}
            </Link>
            <div className="flex min-h-12 items-center gap-3 px-2">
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
          <Line />
          <SignOutForm>
            <button type="submit" className={cn(ROW, "font-semibold")}>
              {labels.signOut}
            </button>
          </SignOutForm>
        </>
      )}
    </BottomSheet>
  );
}
