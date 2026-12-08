import { cn } from "@/lib/utils";

/** A count as shown in the menu: over 99 reads "99+". */
export const countText = (count: number) => (count > 99 ? "99+" : String(count));

/**
 * The red count pill on a menu page (sidebar row, rail icon, phone tab). It is hidden from
 * screen readers: the link says the count in words. `corner` places it on an icon's corner.
 */
export function CountPill({
  count,
  corner,
  className,
}: {
  count?: number;
  corner?: boolean;
  className?: string;
}) {
  return count ? (
    <span
      aria-hidden
      className={cn(
        "bg-danger-solid text-danger-solid-foreground rounded-full text-center leading-5 tabular-nums",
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
