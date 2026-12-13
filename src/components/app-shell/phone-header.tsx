import Link from "@/components/ui/link";
import { Search } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { NotificationsLink } from "./notifications-link";
import { RegulatoryLink } from "./regulatory-link";

/**
 * Round outlined buttons on the light phone header (approved phone board, 12/12/2026), the same
 * as the desktop header's search and notifications buttons.
 */
/**
 * Round icon buttons on navy (the Overview's dark hero until Stage 3 restyles it): light ink, a
 * faint ring, a lighter wash on hover and a turquoise focus ring.
 */
export const NAVY_ICON_BUTTON =
  "glass-button glass-on-dark text-sidebar-foreground [--ring:var(--accent)]";

/** Crystal-clear glass round buttons with an iPhone-style shadow (owner, 12/12/2026). */
/** Round outlined buttons on the phone band (landing style, board APP5). */
export const PHONE_ICON_BUTTON = "band-control";

/**
 * The phone account menu's panel scrolls inside: `AccountMenu above="[data-bottom-bar]"` caps
 * its height to end above the bottom bar wherever the header sits (the demo banner can push it
 * down), and this CSS cap covers the first paint. The header also stacks above the bar.
 */
export const PHONE_MENU_PANEL =
  "max-h-[calc(100dvh-10rem-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain";

/**
 * The phone header (below 768 px) on the blue-to-teal band (landing style, board APP5): the
 * logo and "Taventra Hub", then round outlined search, Regulatory and notifications buttons and
 * the account menu as a white pill. It stays at the top while the
 * page scrolls (64 px, `--app-header-h`, which sticky page parts such as a checklist's progress
 * use as their `top`).
 * The property picker sits on the light strip below it (`PhoneContext`), which scrolls away.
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
      data-band
      className={cn(
        "sticky top-0 z-30 flex h-(--app-header-h) items-center bg-(image:--band) px-4 text-white md:hidden print:hidden",
        // Four round buttons and the logo need the narrower gap to fit a 360 px phone.
        regulatory ? "gap-1" : "gap-2",
      )}
    >
      <Link href={home} className="mr-auto inline-flex min-h-11 shrink-0 items-center rounded-md">
        <Logo compact tone="onDark" />
      </Link>
      <Link
        href={search.href}
        className={`${PHONE_ICON_BUTTON} flex size-11 shrink-0 items-center justify-center rounded-full`}
        aria-label={search.label}
      >
        <Search className="size-5" aria-hidden />
      </Link>
      {regulatory ? <RegulatoryLink {...regulatory} className={PHONE_ICON_BUTTON} /> : null}
      <NotificationsLink {...notifications} className={PHONE_ICON_BUTTON} />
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
