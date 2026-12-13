import type { LucideIcon } from "lucide-react";
import Link from "@/components/ui/link";
import { Badge } from "@/components/ui/feedback";

type BadgeTone = React.ComponentProps<typeof Badge>["tone"];

/** The list inside a clear-glass header panel (plan 2026-12-13). */
export function GlassRows({ children }: { children: React.ReactNode }) {
  return <ul className="flex flex-col gap-3">{children}</ul>;
}

/**
 * One row of a clear-glass header panel: a 44px link with the band icon disc, a one-line title,
 * an optional meta line and an optional status badge (the same look as the area "Needs you" rows).
 */
export function GlassRow({
  href,
  icon: Icon,
  title,
  meta,
  status,
}: {
  href: string;
  icon: LucideIcon;
  title: string;
  meta?: string;
  status?: { label: string; tone?: BadgeTone };
}) {
  return (
    <li>
      <Link
        href={href}
        className="hover:bg-surface/60 -mx-2 flex min-h-11 items-center gap-3 rounded-xl px-2 py-1"
      >
        <span
          aria-hidden
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-(image:--band) text-white [&_svg]:size-4"
        >
          <Icon />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-bold">{title}</span>
          {meta ? (
            <span className="text-muted-foreground block truncate text-xs">{meta}</span>
          ) : null}
        </span>
        {status ? <Badge tone={status.tone}>{status.label}</Badge> : null}
      </Link>
    </li>
  );
}
