import { cn } from "@/lib/utils";

/** A count as shown in the menu: over 99 reads "99+". */
export const countText = (count: number) => (count > 99 ? "99+" : String(count));

/**
 * The count pill on a menu page (sidebar row, rail icon, phone tab, More and Me rows). It is
 * hidden from screen readers: the link says the count in words. `corner` places it on an icon's
 * corner. Red (`danger-solid`) in the navigation; `tone="ink"` on the light page lists.
 */
export function CountPill({
  count,
  corner,
  tone = "danger",
  className,
}: {
  count?: number;
  corner?: boolean;
  tone?: "danger" | "ink";
  className?: string;
}) {
  return count ? (
    <span
      aria-hidden
      className={cn(
        "rounded-full text-center leading-5 tabular-nums",
        tone === "ink"
          ? "bg-ink text-ink-foreground"
          : "bg-danger-solid text-danger-solid-foreground",
        corner
          ? "absolute min-w-5 px-1 text-[11px] font-extrabold"
          : "min-w-6 px-2 text-xs font-bold",
        className,
      )}
    >
      {countText(count)}
    </span>
  ) : null;
}
