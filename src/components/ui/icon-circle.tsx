import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const tones = {
  accent: "bg-tint text-accent-text",
  success: "bg-success-tint text-success",
  warning: "bg-warning-tint text-warning",
  danger: "bg-danger-tint text-danger",
  info: "bg-info/12 text-info",
  leave: "bg-leave/12 text-leave",
  neutral: "bg-neutral-tint text-neutral-foreground",
  /** The area colour of an area dashboard (needs an `.area-* .header-area` ancestor). */
  area: "bg-(--area-soft) text-(--area-ink)",
} as const;

const sizes = {
  sm: "size-[34px] [&_svg]:size-4",
  md: "size-11 [&_svg]:size-5",
  lg: "size-[52px] [&_svg]:size-6",
} as const;

/** Tinted icon holder: a rounded square, as on the FINAL boards (the name is historical). The icon is decorative: pair it with visible text. */
export function IconCircle({
  icon: Icon,
  tone = "accent",
  size = "md",
  className,
}: {
  icon: LucideIcon;
  tone?: keyof typeof tones;
  size?: keyof typeof sizes;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[10px]",
        tones[tone],
        sizes[size],
        className,
      )}
    >
      <Icon aria-hidden />
    </span>
  );
}
