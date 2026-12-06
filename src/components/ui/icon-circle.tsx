import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const tones = {
  accent: "bg-tint text-accent-text",
  success: "bg-success/12 text-success",
  warning: "bg-warning/12 text-warning",
  danger: "bg-danger/12 text-danger",
  info: "bg-info/12 text-info",
  leave: "bg-leave/12 text-leave",
  neutral: "bg-surface-muted text-muted-foreground",
} as const;

const sizes = {
  sm: "size-[34px] [&_svg]:size-4",
  md: "size-11 [&_svg]:size-5",
  lg: "size-[52px] [&_svg]:size-6",
} as const;

/** Round, tinted icon holder. The icon is decorative: pair it with visible text. */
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
        "inline-flex shrink-0 items-center justify-center rounded-full",
        tones[tone],
        sizes[size],
        className,
      )}
    >
      <Icon aria-hidden />
    </span>
  );
}
