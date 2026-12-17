"use client";

import { Scale } from "lucide-react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { useLiveCount } from "./live-badge";

/**
 * Regulatory in the desktop top bar (owner, 12b menu bar, 17/12/2026): the scales icon, its name
 * from 1280 px, and the live count of items to review. Shown only to people who can open
 * Regulatory Intelligence (the page checks again). No count while it loads or when it could not
 * be read, never a wrong 0.
 */
export function RegulatoryLink({
  href,
  label,
  countLabel,
  className,
}: {
  href: string;
  label: string;
  /** "Regulatory ({count} to review)": the raw message, filled in here. */
  countLabel: string;
  className?: string;
}) {
  const count = useLiveCount("regulatory");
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
      <Scale className="size-5" aria-hidden />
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
