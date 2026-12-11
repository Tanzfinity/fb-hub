import Link from "@/components/ui/link";
import { Search } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { NotificationsLink } from "./notifications-link";
import { RegulatoryLink } from "./regulatory-link";

/**
 * Round icon buttons on navy: light ink, a faint ring, a lighter wash on hover, and a turquoise
 * focus ring. The ring colour is set per control, not on the header, so the account menu's
 * white panel keeps the normal dark ring.
 */
export const NAVY_ICON_BUTTON =
  "text-sidebar-foreground border-sidebar-foreground/30 hover:bg-sidebar-foreground/10 border [--ring:var(--accent)]";

/**
 * The phone account menu's panel scrolls inside: `AccountMenu above="[data-bottom-bar]"` caps
 * its height to end above the bottom bar wherever the header sits (the demo banner can push it
 * down), and this CSS cap covers the first paint. The header also stacks above the bar.
 */
export const PHONE_MENU_PANEL =
  "max-h-[calc(100dvh-10rem-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain";

/**
 * The navy phone header (below 768 px), from the approved phone board: the logo and
 * "Taventra Hub", search, notifications and the account menu. It stays at the top while the
 * page scrolls (64 px, `--app-header-h`, which sticky page parts such as a checklist's progress
 * use as their `top`).
 * The property picker sits on the navy strip below it (`PhoneContext`), which scrolls away.
 */
export function PhoneHeader({
  home,
  search,
  notifications,
  regulatory,
  account,
}: {
  home: string;
  search: { href: string; label: string };
  notifications: { href: string; label: string; count: number };
  /** Regulatory Intelligence (module on and regulatory.view), else null. */
  regulatory?: Omit<React.ComponentProps<typeof RegulatoryLink>, "className"> | null;
  account: React.ReactNode;
}) {
  return (
    <header
      data-phone-header
      className={cn(
        "bg-sidebar crystal-glass crystal-glass-bottom text-sidebar-foreground sticky top-0 z-30 flex h-(--app-header-h) items-center px-4 md:hidden print:hidden",
        // Four round buttons and the logo need the narrower gap to fit a 360 px phone.
        regulatory ? "gap-1" : "gap-2",
      )}
    >
      <Link
        href={home}
        className="mr-auto inline-flex min-h-11 shrink-0 items-center rounded-md [--ring:var(--accent)]"
      >
        <Logo tone="sidebar" compact />
      </Link>
      <Link
        href={search.href}
        className={`${NAVY_ICON_BUTTON} flex size-11 shrink-0 items-center justify-center rounded-full`}
        aria-label={search.label}
      >
        <Search className="size-5" aria-hidden />
      </Link>
      {regulatory ? <RegulatoryLink {...regulatory} className={NAVY_ICON_BUTTON} /> : null}
      <NotificationsLink {...notifications} className={NAVY_ICON_BUTTON} />
      {account}
    </header>
  );
}

/** The navy strip under the phone header with the property picker; it scrolls with the page. */
export function PhoneContext({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-phone-context
      className="bg-sidebar crystal-glass text-sidebar-foreground flex min-w-0 items-center px-4 pb-3 [--ring:var(--accent)] md:hidden print:hidden"
    >
      {children}
    </div>
  );
}
