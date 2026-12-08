import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

export type HeroCardProps = {
  title: string;
  value: string | number;
  /** Small text after the figure, e.g. "of 12" or "%". */
  unit?: string;
  pill?: { label: string; tone: "ink" | "danger" };
  note?: ReactNode;
  /** Shown instead of the note when the value is 0, so an empty card still says something. */
  zeroNote?: string;
  /** The window the figure covers ("Today", "This week"), as a small pill. */
  period?: string;
  href: string;
  /** Accessible name for the arrow link, e.g. "Open the Action Centre". */
  linkLabel: string;
  className?: string;
};

/**
 * The one turquoise card on a page: its single most important number, with a
 * round arrow link sitting in a notch cut from the top-right corner. The notch
 * is a mask (`.hero-notch`), so whatever is behind the card shows through.
 * Text on turquoise is always the dark ink.
 */
export function HeroCard({
  title,
  value,
  unit,
  pill,
  note,
  zeroNote,
  period,
  href,
  linkLabel,
  className,
}: HeroCardProps) {
  const zero = value === 0 || value === "0";
  return (
    <div className={cn("relative min-w-0", className)}>
      <div className="hero-notch bg-hero text-hero-foreground flex h-full min-h-44 flex-col justify-between gap-5 rounded-[20px] p-5 sm:p-6">
        <div className="flex items-center gap-2 pr-14">
          <h2 className="text-[15px] leading-snug font-semibold">{title}</h2>
          {period ? (
            <span className="bg-hero-foreground/10 rounded-full px-2.5 py-0.5 text-xs font-semibold">
              {period}
            </span>
          ) : null}
        </div>
        <div>
          <p className="flex items-baseline gap-2 leading-none">
            <span className="text-[40px] font-semibold tracking-[-0.03em] tabular-nums sm:text-[52px]">
              {value}
            </span>
            {unit ? <span className="text-base font-semibold opacity-80">{unit}</span> : null}
          </p>
          {pill || note || (zero && zeroNote) ? (
            <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-snug">
              {pill ? (
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 font-semibold",
                    pill.tone === "danger"
                      ? "bg-danger-solid text-danger-solid-foreground"
                      : "bg-ink text-ink-foreground",
                  )}
                >
                  {pill.label}
                </span>
              ) : null}
              {zero && zeroNote ? <span>{zeroNote}</span> : note ? <span>{note}</span> : null}
            </p>
          ) : null}
        </div>
      </div>
      <Link
        href={href}
        aria-label={linkLabel}
        title={linkLabel}
        className="bg-surface text-foreground hover:bg-surface-muted absolute top-0.5 right-0.5 flex size-11 items-center justify-center rounded-full shadow-sm"
      >
        <ArrowUpRight className="size-5" aria-hidden />
      </Link>
    </div>
  );
}
