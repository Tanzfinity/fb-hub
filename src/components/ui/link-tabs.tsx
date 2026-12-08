import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

export type LinkTab = { href: string; label: string; active: boolean };

/**
 * Pill switch made of links, for changing the view of the same page (This property / All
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
      <ul className="border-border bg-surface-muted inline-flex gap-1 rounded-full border p-1">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              aria-current={tab.active ? "page" : undefined}
              className="text-muted-foreground hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground flex min-h-11 items-center rounded-full px-4 text-[13px] font-bold whitespace-nowrap aria-[current=page]:shadow-[inset_0_0_0_1px_var(--foreground)] sm:min-h-9"
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
