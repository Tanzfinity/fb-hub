import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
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
  /** The words on the button, e.g. "Open the Action Centre". */
  linkLabel: string;
  className?: string;
};

/**
 * The headline card on a page: its single most important number, the title, a note and a
 * clear-glass button to the place that acts on it. A white card with a dark figure (Option A,
 * owner 12/12/2026: no blue band; colour is kept for the main button and for problems). It sizes itself to the space
 * it is given (a container query, not the screen): across a wide space it is one compact
 * band (figure and title, note, button), and when narrow, or one of several cards in a
 * `HeroRow`, it stacks.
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
  const shownNote = zero && zeroNote ? zeroNote : note;
  return (
    <div className={cn("@container min-w-0", className)}>
      <div
        data-hero-card
        className="bg-surface text-foreground shadow-card flex h-full flex-col gap-4 rounded-(--radius-box) border border-(--card-edge) p-5 sm:px-6 @3xl:flex-row @3xl:items-center @3xl:gap-6 @3xl:py-4"
      >
        <div className="flex min-w-0 items-center gap-4">
          <p className="flex shrink-0 items-baseline gap-1.5 leading-none">
            <span className="text-[40px] font-bold tracking-[-0.03em] tabular-nums @3xl:text-[44px]">
              {value}
            </span>
            {unit ? (
              <span className="text-muted-foreground text-base font-semibold">{unit}</span>
            ) : null}
          </p>
          <div className="flex min-w-0 flex-col items-start gap-1">
            <h2 className="text-[16px] leading-snug font-bold">{title}</h2>
            {period ? (
              <span className="bg-neutral-tint text-foreground rounded-full px-2.5 py-0.5 text-xs font-semibold">
                {period}
              </span>
            ) : null}
          </div>
        </div>
        <span aria-hidden className="bg-border hidden w-px self-stretch @3xl:block" />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-[14px] leading-snug">
          {pill ? (
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[13px] font-semibold",
                pill.tone === "danger"
                  ? "bg-danger-tint text-danger"
                  : "bg-neutral-tint text-foreground",
              )}
            >
              {pill.label}
            </span>
          ) : null}
          {shownNote ? <span className="text-muted-foreground">{shownNote}</span> : null}
        </div>
        <Link
          href={href}
          className="glass-button text-foreground inline-flex min-h-11 shrink-0 items-center gap-1.5 self-start rounded-full px-5 text-sm font-bold @3xl:self-auto"
        >
          {linkLabel}
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    </div>
  );
}

/** Several headline cards side by side from 768 px (each stacks in its column); one column on phones. */
export function HeroRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid gap-4 md:grid-cols-[repeat(auto-fit,minmax(18rem,1fr))]", className)}>
      {children}
    </div>
  );
}
