import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

export type LinkTab = { href: string; label: string; active: boolean };

/**
 * Quiet switch made of links, for changing the view of the same page (This property / All
 * properties). The active link is marked `aria-current="page"`. Scrolls sideways on phones.
 */
export function LinkTabs({
  tabs,
  label,
  className,
}: {
  tabs: LinkTab[];
  label: string;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={cn("max-w-full overflow-x-auto", className)}>
      <ul className="inline-flex gap-1">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              aria-current={tab.active ? "page" : undefined}
              className="text-muted-foreground hover:bg-surface-muted hover:text-foreground aria-[current=page]:bg-tint aria-[current=page]:text-tint-foreground flex min-h-11 items-center rounded-(--radius-pick) px-4 text-sm font-semibold whitespace-nowrap aria-[current=page]:font-bold"
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
