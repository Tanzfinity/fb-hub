"use client";

import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { ItemCount } from "./live-badge";
import { ExternalNote, type NavItem } from "./nav-link";
import { externalProps } from "./shell-values";
import { PhoneIcon } from "./phone-icon";
import type { PhoneIconKey } from "./phone-icon-map";

/** A page as a row of the phone's lists: its 3D symbol, its name and one line under it. */
export function PhoneRow({
  page,
  icon,
  line,
  newTab,
}: {
  page: NavItem;
  icon: PhoneIconKey;
  line?: string;
  newTab: string;
}) {
  return (
    <Link
      href={page.href}
      {...externalProps(page)}
      className="border-border bg-surface flex min-h-20 items-center gap-3.5 rounded-(--radius-box) border px-3.5 py-3 shadow-(--shadow-md) transition-transform duration-150 motion-safe:active:scale-98"
    >
      <PhoneIcon name={icon} className="h-[47px] w-[52px]" />
      <span className="min-w-0 flex-1">
        <span className="block leading-6 font-semibold break-words">
          {page.label}
          <ExternalNote item={page} newTab={newTab} />
          <ItemCount item={page}>
            {(n) => (n ? <span className="sr-only"> ({n})</span> : null)}
          </ItemCount>
        </span>
        {line ? (
          <span className="text-muted-foreground block text-sm leading-5">{line}</span>
        ) : null}
      </span>
      <ItemCount item={page}>{(n) => <CountPill count={n} />}</ItemCount>
    </Link>
  );
}

/** Rows under a small heading. */
export function PhoneRows({
  heading,
  className,
  children,
}: {
  heading?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("[&+&]:mt-4", className)}>
      {heading ? <h2 className="mb-1.5 text-lg leading-6 font-semibold">{heading}</h2> : null}
      <ul className="flex flex-col gap-2.5">{children}</ul>
    </section>
  );
}
