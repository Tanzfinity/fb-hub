"use client";

import { Inbox } from "lucide-react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { useLiveCount } from "./live-badge";

/**
 * My work in the top bar (Phase A4): one button with the one count (approvals waiting for
 * them and unread notifications), read with the tab counts at most once a minute. No
 * count while it loads or when it could not be read, never a wrong 0.
 */
export function MyWorkLink({
  href,
  label,
  countLabel,
  className,
}: {
  href: string;
  label: string;
  /** "My work ({count} waiting)": the raw message, filled in here. */
  countLabel: string;
  className?: string;
}) {
  const count = useLiveCount("inbox");
  const shown = count ? count : undefined;
  return (
    <Link
      href={href}
      aria-label={shown ? countLabel.replace("{count}", String(shown)) : label}
      className={cn(
        "relative flex h-11 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold max-xl:w-11 max-xl:px-0",
        className,
      )}
    >
      <Inbox className="size-5" aria-hidden />
      <span className="max-xl:sr-only" aria-hidden>
        {label}
      </span>
      {shown ? (
        <span
          className="bg-danger-solid text-danger-solid-foreground absolute -top-1.5 -right-1.5 min-w-5 rounded-full px-1.5 text-center text-xs leading-5 font-extrabold tabular-nums"
          aria-hidden
        >
          {shown > 99 ? "99+" : shown}
        </span>
      ) : null}
    </Link>
  );
}
