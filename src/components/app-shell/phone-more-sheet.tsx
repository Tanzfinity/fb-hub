"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import Link from "@/components/ui/link";
import { ChevronRight, LayoutGrid, LogOut, Plus, Scale, ShieldCheck, X } from "lucide-react";
import { SignOutForm } from "@/components/push/sign-out-form";
import { cn } from "@/lib/utils";
import { ExternalNote, NavIcon, externalProps, type NavItem } from "./nav-link";
import { ThemeSwitch } from "./theme-switch";

export type MoreSheetLabels = {
  title: string;
  close: string;
  profile: string;
  allPages: string;
  allPagesHint: string;
  yourBusiness: string;
  support: string;
  account: string;
  theme: string;
  security: string;
  legal: string;
  newTab: string;
  switchBusiness: string;
  newBusiness: string;
  signOut: string;
  /** One-line hints under the links, by their icon key (properties, settings, help). */
  hints: Partial<Record<string, string>>;
};

export type MoreSheetProps = {
  initials: string;
  name: string;
  /** "Role · Business". */
  roleLine: string;
  profileHref: string;
  /** The full list of pages (/more), so every page stays reachable. */
  allPagesHref: string;
  /** Properties & departments, Settings & permissions and Help, each only when permitted. */
  links: NavItem[];
  showSecurity: boolean;
  organisations: { id: string; name: string; slug: string }[];
  currentOrgId: string;
  labels: MoreSheetLabels;
};

const ROW =
  "hover:bg-surface-muted flex min-h-11 w-full items-center gap-3 rounded-2xl px-2 py-2 text-left";
const SMALL_ROW =
  "text-foreground hover:bg-surface-muted flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm";
const TILE =
  "bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-xl";

function Heading({ children }: { children: ReactNode }) {
  return (
    <h3 className="text-muted-foreground px-2 pt-3 pb-1 text-xs font-extrabold tracking-wide uppercase">
      {children}
    </h3>
  );
}

function LinkRow({ item, hint, newTab }: { item: NavItem; hint?: string; newTab: string }) {
  return (
    <Link href={item.href} {...externalProps(item)} className={ROW}>
      <span aria-hidden className={TILE}>
        <NavIcon name={item.icon} className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-foreground block text-[15px] font-bold">
          {item.label}
          <ExternalNote item={item} newTab={newTab} />
        </span>
        {hint ? <span className="text-muted-foreground block text-[13px]">{hint}</span> : null}
      </span>
      <ChevronRight aria-hidden className="text-muted-foreground size-4 shrink-0" />
    </Link>
  );
}

/**
 * The phone More sheet for managers (approved board FINAL-phone-more, owner 12/12/2026): who the
 * person is with a Profile link, an All pages row to the full list at /more, their business links
 * and Help, the account rows (security, legal, switch business), the theme and Sign out. A modal
 * <dialog>: Escape, the close button and a tap on the dimmed page close it.
 */
export function MoreSheet({
  id,
  open,
  onClose,
  initials,
  name,
  roleLine,
  profileHref,
  allPagesHref,
  links,
  showSecurity,
  organisations,
  currentOrgId,
  labels,
}: MoreSheetProps & { id: string; open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal?.();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const business = links.filter((l) => l.icon !== "help");
  const support = links.filter((l) => l.icon === "help");

  return (
    <dialog
      ref={ref}
      id={id}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // A tap on the dimmed page (the dialog box itself, outside the sheet) closes it.
        if (e.target === e.currentTarget) onClose();
      }}
      className="bg-surface text-foreground fixed inset-x-0 top-auto bottom-0 m-0 max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-3xl p-0 shadow-[0_-12px_40px_rgb(16_44_64/0.25)] backdrop:bg-[rgb(16_44_64/0.45)] backdrop:backdrop-blur-[2px] md:hidden"
    >
      <div className="px-3 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div aria-hidden className="bg-border mx-auto mb-2 h-1.5 w-10 rounded-full" />
        <h2 id={titleId} className="sr-only">
          {labels.title}
        </h2>
        <div className="flex items-center gap-3 px-2 pb-3">
          <span
            aria-hidden
            className="bg-ink text-ink-foreground glass-rim flex size-12 shrink-0 items-center justify-center rounded-xl text-base font-extrabold"
          >
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-extrabold">{name}</span>
            <span className="text-muted-foreground block truncate text-[13px]">{roleLine}</span>
          </span>
          <Link
            href={profileHref}
            className="text-primary flex min-h-11 items-center px-1 text-sm font-bold underline underline-offset-4"
          >
            {labels.profile}
          </Link>
          <button
            type="button"
            aria-label={labels.close}
            onClick={onClose}
            className="glass-button text-foreground flex size-11 shrink-0 items-center justify-center rounded-full"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <div aria-hidden className="bg-border mx-2 h-px" />

        <Link href={allPagesHref} className={cn(ROW, "mt-2")}>
          <span aria-hidden className={TILE}>
            <LayoutGrid className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="text-foreground block text-[15px] font-bold">{labels.allPages}</span>
            <span className="text-muted-foreground block text-[13px]">{labels.allPagesHint}</span>
          </span>
          <ChevronRight aria-hidden className="text-muted-foreground size-4 shrink-0" />
        </Link>

        {business.length ? (
          <section>
            <Heading>{labels.yourBusiness}</Heading>
            <ul>
              {business.map((item) => (
                <li key={item.href}>
                  <LinkRow item={item} hint={labels.hints[item.icon]} newTab={labels.newTab} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {support.length ? (
          <section>
            <Heading>{labels.support}</Heading>
            <ul>
              {support.map((item) => (
                <li key={item.href}>
                  <LinkRow item={item} hint={labels.hints[item.icon]} newTab={labels.newTab} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <div aria-hidden className="bg-border mx-2 my-3 h-px" />
        <div className="flex items-center gap-3 px-2">
          <span className="text-[15px] font-bold">{labels.theme}</span>
          <ThemeSwitch className="flex-1" />
        </div>

        <section>
          <Heading>{labels.account}</Heading>
          {showSecurity ? (
            <Link href="/account/security" className={SMALL_ROW}>
              <ShieldCheck aria-hidden className="text-muted-foreground size-4.5" />
              {labels.security}
            </Link>
          ) : null}
          <Link href="/legal" target="_blank" rel="noopener" className={SMALL_ROW}>
            <Scale aria-hidden className="text-muted-foreground size-4.5" />
            <span>
              {labels.legal}
              <span className="sr-only"> {labels.newTab}</span>
            </span>
          </Link>
          <p className="text-muted-foreground px-3 pt-2 pb-1 text-xs font-semibold">
            {labels.switchBusiness}
          </p>
          <ul>
            {organisations.map((org) => (
              <li key={org.id}>
                <Link
                  href={`/app/${org.slug}`}
                  aria-current={org.id === currentOrgId ? "true" : undefined}
                  className={cn(SMALL_ROW, "aria-[current=true]:font-bold")}
                >
                  <span className="min-w-0 truncate">{org.name}</span>
                </Link>
              </li>
            ))}
            <li>
              <Link href="/onboarding" className={cn(SMALL_ROW, "text-muted-foreground")}>
                <Plus aria-hidden className="size-4" />
                {labels.newBusiness}
              </Link>
            </li>
          </ul>
        </section>

        <div aria-hidden className="bg-border mx-2 my-3 h-px" />
        <SignOutForm>
          <button
            type="submit"
            className="text-danger flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-bold"
          >
            <LogOut aria-hidden className="size-5" />
            {labels.signOut}
          </button>
        </SignOutForm>
      </div>
    </dialog>
  );
}
