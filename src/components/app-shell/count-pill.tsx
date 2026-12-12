import { cn } from "@/lib/utils";

/** A count as shown in the menu: over 99 reads "99+". */
export const countText = (count: number) => (count > 99 ? "99+" : String(count));

/**
 * The count pill on a menu page (sidebar row, rail icon, phone tab, More and Me rows). It is
 * hidden from screen readers: the link says the count in words. `corner` places it on an icon's
 * corner. Red (`danger-solid`) in the menu; `tone="ink"` on the light page lists; on the
 * sub-menu tabs grey (`neutral`), or soft red (`late`) when something there is overdue (Option A).
 */
export function CountPill({
  count,
  corner,
  tone = "danger",
  className,
}: {
  count?: number;
  corner?: boolean;
  tone?: "danger" | "ink" | "neutral" | "late";
  className?: string;
}) {
  return count ? (
    <span
      aria-hidden
      className={cn(
        "rounded-full text-center leading-5 tabular-nums",
        {
          ink: "bg-ink text-ink-foreground",
          neutral: "bg-neutral-tint text-foreground",
          late: "bg-danger-tint text-danger",
          danger: "bg-danger-solid text-danger-solid-foreground",
        }[tone],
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
