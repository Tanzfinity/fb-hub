"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { LogOut, Plus, Scale, ShieldCheck } from "lucide-react";
import { SignOutForm } from "@/components/push/sign-out-form";
import { cn } from "@/lib/utils";
import { HEADER_WORD } from "./header-classes";
import { TopPanelLink, type NavItem } from "./nav-link";
import { ThemeSwitch } from "./theme-switch";

export type AccountMenuLabels = {
  account: string;
  security: string;
  legal: string;
  newTab: string;
  switchBusiness: string;
  newBusiness: string;
  signOut: string;
};

const row =
  "text-foreground hover:bg-surface-muted flex min-h-10 w-full items-center gap-3 rounded-sm px-3 py-2 text-left text-sm";

/**
 * The person's initials in the top bar, opening a panel with who they are, the
 * theme, two-step sign-in, legal pages, the business switcher and sign out.
 * A disclosure (links and buttons), not an ARIA menu.
 */
export function AccountMenu({
  initials,
  name,
  roleName,
  organisations,
  currentOrgId,
  showSecurity,
  links = [],
  showName = false,
  buttonClassName,
  panelClassName,
  above,
  labels,
}: {
  initials: string;
  name: string;
  roleName: string;
  organisations: { id: string; name: string; slug: string }[];
  currentOrgId: string;
  showSecurity: boolean;
  /** Workspace pages to list (see accountMenuLinks). */
  links?: NavItem[];
  /** The computer header: the person's name on the button from 1280 px, their initials below. */
  showName?: boolean;
  /** Replaces the round ink button's colours (the navy phone header uses an outlined one). */
  buttonClassName?: string;
  /** Extra panel classes (the phone header caps its height so it scrolls inside). */
  panelClassName?: string;
  /**
   * A selector for a fixed bar the open panel must stay above (the phone bottom bar): the panel's
   * height is capped to end 8px above it and it scrolls inside, so no item is ever hidden.
   */
  above?: string;
  labels: AccountMenuLabels;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  // Close after its links navigate (Settings, Properties are in-app pages).
  const pathname = usePathname();
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(false);
  }
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Keep the open panel clear of the bar, also as the page scrolls or the window resizes.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !above || !el) return;
    const fit = () => {
      const bar = document.querySelector(above)?.getBoundingClientRect();
      const limit = bar && bar.height > 0 ? bar.top : window.innerHeight;
      el.style.maxHeight = `${Math.max(120, limit - el.getBoundingClientRect().top - 8)}px`;
    };
    fit();
    window.addEventListener("scroll", fit, { passive: true });
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("scroll", fit);
      window.removeEventListener("resize", fit);
      el.style.maxHeight = "";
    };
  }, [open, above]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={root}
      className="relative"
      onBlur={(e) => {
        // Focus moved to something outside the menu (Tab past the end, for example).
        if (e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={showName ? `${name}, ${labels.account}` : labels.account}
        title={name}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          showName
            ? HEADER_WORD
            : "flex h-11 min-w-11 items-center justify-center rounded-full text-sm font-extrabold",
          !showName && (buttonClassName ?? "bg-ink text-ink-foreground glass-rim"),
        )}
      >
        {showName ? (
          <span className="max-w-40 truncate">{name.split(" ")[0]}</span>
        ) : (
          <span aria-hidden>{initials}</span>
        )}
      </button>
      <div
        ref={panel}
        id={panelId}
        hidden={!open}
        className={cn(
          "bg-surface text-foreground border-border absolute top-full right-0 z-30 mt-2 w-72 rounded-md border p-2 shadow-lg",
          panelClassName,
        )}
      >
        <div className="px-3 pt-1 pb-3">
          <p className="truncate text-sm font-semibold">{name}</p>
          <p className="text-muted-foreground truncate text-xs">{roleName}</p>
        </div>
        <ThemeSwitch className="mb-2" />
        {showSecurity ? (
          <Link href="/account/security" className={row}>
            <ShieldCheck className="text-muted-foreground size-4.5" aria-hidden />
            {labels.security}
          </Link>
        ) : null}
        <Link href="/legal" target="_blank" rel="noopener" className={row}>
          <Scale className="text-muted-foreground size-4.5" aria-hidden />
          <span>
            {labels.legal}
            <span className="sr-only"> {labels.newTab}</span>
          </span>
        </Link>
        {links.length ? (
          <>
            <div aria-hidden className="bg-border mx-1.5 my-2 h-px" />
            <ul>
              {links.map((item) => (
                <li key={item.href}>
                  <TopPanelLink item={item} newTab={labels.newTab} />
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <div aria-hidden className="bg-border mx-1.5 my-2 h-px" />
        <p className="text-muted-foreground px-3 pb-1 text-xs font-semibold">
          {labels.switchBusiness}
        </p>
        <ul>
          {organisations.map((org) => (
            <li key={org.id}>
              <Link
                href={`/app/${org.slug}`}
                aria-current={org.id === currentOrgId ? "true" : undefined}
                className={cn(row, "aria-[current=true]:font-semibold")}
              >
                <span className="min-w-0 truncate">{org.name}</span>
              </Link>
            </li>
          ))}
          <li>
            <Link href="/onboarding" className={cn(row, "text-muted-foreground")}>
              <Plus className="size-4" aria-hidden />
              {labels.newBusiness}
            </Link>
          </li>
        </ul>
        <div aria-hidden className="bg-border mx-1.5 my-2 h-px" />
        <SignOutForm>
          <button type="submit" className={row}>
            <LogOut className="text-muted-foreground size-4.5" aria-hidden />
            {labels.signOut}
          </button>
        </SignOutForm>
      </div>
    </div>
  );
}
