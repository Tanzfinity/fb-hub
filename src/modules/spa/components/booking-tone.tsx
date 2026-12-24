import { Badge } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import type { BookingTone } from "../diary";

/**
 * How each booking tone looks, on the diary, in its key and on the lists. In Sunrise (owner,
 * 24/12/2026) booked is gold, confirmed mauve and checked in green; completed is quiet with a green
 * edge; cancelled and no-show are faded with a dashed edge, so they never pass for booked. The
 * word is always written next to the colour.
 */
export const TONE_CLASS: Record<BookingTone, string> = {
  booked: "border-diary-booked-edge bg-diary-booked text-foreground",
  confirmed: "border-diary-confirmed-edge bg-diary-confirmed text-foreground",
  checked_in: "border-success bg-diary-checked-in text-foreground",
  completed: "border-input border-l-success bg-surface text-foreground border-l-[6px]",
  // Quieter by colour, not opacity, so the words keep 4.5:1.
  cancelled: "border-input bg-surface-muted text-muted-foreground border-dashed",
  no_show: "border-input bg-surface-muted text-muted-foreground border-dashed",
};

/** Blocked time: dark hatching. Closed time: the quiet surface. Turnover: thin plum hatching. */
export const BLOCK_CLASS =
  "border-foreground bg-surface-muted bg-[repeating-linear-gradient(135deg,color-mix(in_srgb,var(--foreground)_45%,transparent)_0_3px,transparent_3px_9px)]";
export const CLOSED_CLASS = "bg-neutral-tint";
export const TURNOVER_CLASS =
  "border-dashed border-diary-turnover bg-[repeating-linear-gradient(135deg,var(--diary-turnover)_0_2px,transparent_2px_8px)] opacity-60";

/** A booking's status as a pill in its diary colour, for lists. */
export function ToneBadge({ tone, label }: { tone: BookingTone; label: string }) {
  return (
    <Badge data-tone={tone} className={cn("shrink-0", TONE_CLASS[tone])}>
      {label}
    </Badge>
  );
}
