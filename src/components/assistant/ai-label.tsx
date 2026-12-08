import { cn } from "@/lib/utils";

/**
 * The small "AI" chip beside Manager Assistant entry buttons. Decorative: the button's own text
 * ("Ask Manager Assistant") is its accessible name, so the chip is hidden from assistive tech.
 * `label` is the translated `assistant.aiLabel`.
 */
export function AiLabel({ label, className }: { label: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-ai-chip text-accent-text inline-flex items-center rounded-full px-1.5 py-px text-[11px] leading-4 font-semibold",
        className,
      )}
    >
      {label}
    </span>
  );
}
