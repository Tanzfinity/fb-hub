"use client";

import { usePathname } from "next/navigation";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { HEADER_WORD } from "./header-classes";
import { useWorkCount, useWorkFailed, WorkCount } from "./work-count";

/** My work in the header, with the one red number (work-count.tsx); underlined on its page. */
export function MyWorkLink({
  href,
  label,
  countLabels,
  notChecked,
}: {
  href: string;
  label: string;
  /** "My work, {count} things need you" (`many` is the raw message, filled in here). */
  countLabels: { one: string; many: string };
  /** "My work, could not check what needs you": the whole link, when the list failed. */
  notChecked: string;
}) {
  const count = useWorkCount();
  const failed = useWorkFailed();
  const current = usePathname() === href;
  const said = count === 1 ? countLabels.one : countLabels.many.replace("{count}", String(count));
  return (
    <Link
      href={href}
      aria-label={failed ? notChecked : count ? said : undefined}
      title={failed ? notChecked : undefined}
      aria-current={current ? "page" : undefined}
      className={cn(
        HEADER_WORD,
        current && "rounded-none shadow-[inset_0_-3px_var(--foreground)] hover:no-underline",
      )}
    >
      {label}
      <WorkCount count={count} />
      {failed ? (
        <span className="text-muted-foreground" aria-hidden>
          ?
        </span>
      ) : null}
    </Link>
  );
}
