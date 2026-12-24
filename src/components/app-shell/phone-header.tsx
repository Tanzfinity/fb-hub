import Link from "@/components/ui/link";
import { Search } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { NotificationsLink } from "./notifications-link";

/** A bordered 44 px button in the phone header. */
export const PHONE_ICON_BUTTON =
  "bg-surface border-input text-foreground hover:bg-surface-muted border";

/**
 * The phone account menu's panel scrolls inside: `AccountMenu above="[data-bottom-bar]"` caps
 * its height to end above the bottom bar wherever the header sits (the demo banner can push it
 * down), and this CSS cap covers the first paint. The header also stacks above the bar.
 */
export const PHONE_MENU_PANEL =
  "max-h-[calc(100dvh-10rem-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain";

/**
 * The phone header (below 768 px; design 2026-12-23, section 4). Managers: the leaf, the property,
 * Search and New; their account is in the Menu sheet. Staff keep theirs: the logo, alerts and the
 * account menu, with the property on the strip below (`PhoneContext`). It stays at the top while
 * the page scrolls (64 px, `--app-header-h`, which sticky page parts such as a checklist's
 * progress use as their `top`).
 */
export function PhoneHeader({
  home,
  property,
  search,
  notifications,
  newMenu,
  account,
}: {
  home: string;
  /** The property picker, beside the leaf. Without it the whole logo shows. */
  property?: React.ReactNode;
  search?: { href: string; label: string };
  notifications?: { href: string; label: string; count: number };
  /** "New" (Phase A3), after search. */
  newMenu?: React.ReactNode;
  account?: React.ReactNode;
}) {
  return (
    <header
      data-phone-header
      className="bg-header text-header-foreground border-border sticky top-0 z-30 flex h-(--app-header-h) items-center gap-2 border-b px-4 max-[400px]:gap-1.5 md:hidden print:hidden"
    >
      <Link
        href={home}
        className={cn(
          "inline-flex min-h-11 min-w-11 shrink-0 items-center rounded-md",
          property
            ? "[&_.font-display]:sr-only"
            : // Below 360 px only the leaf is seen (the words are still read out): no sideways scroll.
              "mr-auto max-[359px]:[&_.font-display]:sr-only",
        )}
      >
        <Logo compact />
      </Link>
      {property ? <div className="min-w-0 flex-1">{property}</div> : null}
      {search ? (
        <Link
          href={search.href}
          className={`${PHONE_ICON_BUTTON} flex size-11 shrink-0 items-center justify-center rounded-(--radius-button)`}
          aria-label={search.label}
        >
          <Search className="size-5" aria-hidden />
        </Link>
      ) : null}
      {newMenu}
      {notifications ? (
        <NotificationsLink {...notifications} className={PHONE_ICON_BUTTON} />
      ) : null}
      {account}
    </header>
  );
}

/** The light strip under the phone header with the property picker; it scrolls with the page. */
export function PhoneContext({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-phone-context
      className="bg-surface border-border flex min-w-0 items-center border-b px-4 py-2 md:hidden print:hidden"
    >
      {children}
    </div>
  );
}
