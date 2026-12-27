import { Badge } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import type { BookingTone } from "../diary";

/**
 * How each booking tone looks, on the diary, in its key and on the lists. In Sunrise (owner,
 * 24/12/2026) booked is peach (owner, 27/12/2026), confirmed mauve and checked in green; completed is quiet with a green
 * edge; cancelled and no-show are faded with a dashed edge, so they never pass for booked. The
 * word is always written next to the colour.
 */
export const TONE_CLASS: Record<BookingTone, string> = {
  booked: "border-diary-booked-edge bg-diary-booked text-diary-booked-ink",
  confirmed: "border-diary-confirmed-edge bg-diary-confirmed text-foreground",
  checked_in: "border-success bg-diary-checked-in text-foreground",
  completed: "border-input border-l-success bg-surface text-foreground border-l-[6px]",
  // Quieter by colour, not opacity, so the words keep 4.5:1.
  cancelled: "border-input bg-surface-muted text-muted-foreground border-dashed",
  no_show: "border-input bg-surface-muted text-muted-foreground border-dashed",
};

/**
 * The same states as solid blocks, from 768 px on screen (`raised.css`): in the diary and its key,
 * on top of `TONE_CLASS`, which phones and paper keep. Cancelled and no-show stay flat.
 */
export const TONE_BLOCK: Record<BookingTone, string> = {
  booked: "block-3d block-3d-inset tone-booked",
  confirmed: "block-3d block-3d-inset tone-confirmed",
  checked_in: "block-3d block-3d-inset dept-green",
  completed: "block-3d block-3d-inset tone-completed",
  cancelled: "",
  no_show: "",
};

/** Blocked time: dark hatching. Closed time: the quiet surface. Turnover: thin plum hatching. */
export const BLOCK_CLASS =
  "border-foreground bg-surface-muted bg-[repeating-linear-gradient(135deg,color-mix(in_srgb,var(--foreground)_45%,transparent)_0_3px,transparent_3px_9px)]";
export const CLOSED_CLASS = "bg-neutral-tint";
export const TURNOVER_CLASS =
  "border-dashed border-diary-turnover bg-[repeating-linear-gradient(135deg,var(--diary-turnover)_0_2px,transparent_2px_8px)] opacity-60";

/** A booking's status for lists. Sunrise shows the word alone, so it keeps the page's own ink. */
export function ToneBadge({ tone, label }: { tone: BookingTone; label: string }) {
  return (
    <Badge
      data-tone={tone}
      className={cn("shrink-0", TONE_CLASS[tone], tone === "booked" && "text-foreground")}
    >
      {label}
    </Badge>
  );
}
