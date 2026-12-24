"use client";

import Link from "@/components/ui/link";
import { useLiveCount } from "./live-badge";
import { countText } from "./count-pill";
import { HEADER_WORD } from "./header-classes";

/**
 * My work in the header (Phase A4), with the one red number, read with the tab counts at most
 * once a minute. No number while it loads or when it could not be read, never a wrong 0.
 */
export function MyWorkLink({
  href,
  label,
  countLabel,
}: {
  href: string;
  label: string;
  /** "My work ({count} waiting)": the raw message, filled in here. */
  countLabel: string;
}) {
  const count = useLiveCount("inbox");
  return (
    <Link
      href={href}
      aria-label={count ? countLabel.replace("{count}", String(count)) : undefined}
      className={HEADER_WORD}
    >
      {label}
      {count ? (
        <span
          className="bg-count text-count-foreground min-w-6 rounded-full px-1.5 text-center text-xs leading-6 font-bold tabular-nums"
          aria-hidden
        >
          {countText(count)}
        </span>
      ) : null}
    </Link>
  );
}
