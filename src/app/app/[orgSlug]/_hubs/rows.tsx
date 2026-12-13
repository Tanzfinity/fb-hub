import { cn } from "@/lib/utils";

/** Summary rows on a hub card (plan 2026-12-13): 3 rows, 2 on phones; "View all" has the rest. */
export const HUB_ROWS = 3;

export function HubRows({
  items,
  empty,
}: {
  items: { id: string; main: string; side?: React.ReactNode }[];
  empty: string;
}) {
  if (!items.length) return <p className="text-muted-foreground text-sm">{empty}</p>;
  return (
    <ul className="divide-border divide-y">
      {items.slice(0, HUB_ROWS).map((i, n) => (
        <li
          key={i.id}
          className={cn(
            "flex min-h-11 items-center justify-between gap-3 py-2 text-sm",
            n === HUB_ROWS - 1 && "max-sm:hidden",
          )}
        >
          <span className="min-w-0 truncate">{i.main}</span>
          {i.side ? <span className="shrink-0">{i.side}</span> : null}
        </li>
      ))}
    </ul>
  );
}
