"use client";

import Link from "@/components/ui/link";
import { HEADER_WORD } from "./header-classes";
import { useWorkCount, WorkCount } from "./work-count";

/** My work in the header, with the one red number (work-count.tsx). */
export function MyWorkLink({
  href,
  label,
  countLabels,
}: {
  href: string;
  label: string;
  /** "My work, {count} things need you" (`many` is the raw message, filled in here). */
  countLabels: { one: string; many: string };
}) {
  const count = useWorkCount();
  const said = count === 1 ? countLabels.one : countLabels.many.replace("{count}", String(count));
  return (
    <Link href={href} aria-label={count ? said : undefined} className={HEADER_WORD}>
      {label}
      <WorkCount count={count} />
    </Link>
  );
}
