import Link from "@/components/ui/link";
import { Search } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { NotificationsLink } from "./notifications-link";

/**
 * Round icon buttons on navy: light ink, a faint ring, a lighter wash on hover, and a turquoise
 * focus ring. The ring colour is set per control, not on the header, so the account menu's
 * white panel keeps the normal dark ring.
 */
export const NAVY_ICON_BUTTON =
  "text-sidebar-foreground border-sidebar-foreground/30 hover:bg-sidebar-foreground/10 border [--ring:var(--accent)]";

/**
 * The navy phone header (below 768 px), from the approved phone board: the logo and
 * "Taventra Hub", search, notifications and the account menu. It stays at the top while the
 * page scrolls (64 px, which sticky page parts such as a checklist's progress allow for).
 * The property picker sits on the navy strip below it (`PhoneContext`), which scrolls away.
 */
export function PhoneHeader({
  home,
  search,
  notifications,
  account,
}: {
  home: string;
  search: { href: string; label: string };
  notifications: { href: string; label: string; count: number };
  account: React.ReactNode;
}) {
  return (
    <header
      data-phone-header
      className="bg-sidebar text-sidebar-foreground sticky top-0 z-20 flex h-16 items-center gap-2 px-4 md:hidden print:hidden"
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
      className="bg-sidebar text-sidebar-foreground flex min-w-0 items-center px-4 pb-3 [--ring:var(--accent)] md:hidden print:hidden"
    >
      {children}
    </div>
  );
}
