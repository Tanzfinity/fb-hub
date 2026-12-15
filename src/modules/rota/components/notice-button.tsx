import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { MoreMenu } from "./more-menu";

const tones = {
  warning: "border-warning/40 bg-warning-tint text-warning",
  danger: "border-danger/40 bg-danger-tint text-danger",
  info: "border-border bg-surface text-foreground",
} as const;

/**
 * A rota notice as a small button (owner, 15/12/2026): the short label sits beside the week
 * line and a click, Enter or Space opens the full text in a small panel. Built on
 * {@link MoreMenu}, so it works without script and Escape or a click outside closes it.
 */
export function NoticeButton({
  icon: Icon,
  label,
  tone,
  children,
}: {
  icon: LucideIcon;
  label: React.ReactNode;
  tone: keyof typeof tones;
  children: React.ReactNode;
}) {
  return (
    <MoreMenu
      align="left"
      label={
        <>
          <Icon className="size-3.5 shrink-0" aria-hidden />
          {label}
        </>
      }
      summaryClassName={cn(
        "focus-visible:ring-ring inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold focus-visible:ring-2 focus-visible:outline-none sm:min-h-8 [&>svg:last-child]:size-3.5",
        tones[tone],
      )}
      panelClassName="w-[22rem] gap-3 p-3 text-foreground"
    >
      {children}
    </MoreMenu>
  );
}
