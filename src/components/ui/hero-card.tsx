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
 * The one blue headline card on a page: its single most important number, the title,
 * a note and a white button to the place that acts on it. It sizes itself to the space
 * it is given (a container query, not the screen): across a wide space it is one compact
 * band (figure and title, note, button), and when narrow, or one of several cards in a
 * `HeroRow`, it stacks. Text on the blue is always `--hero-foreground`.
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
        className="bg-hero text-hero-foreground flex h-full flex-col gap-4 rounded-[20px] p-5 sm:px-6 @3xl:flex-row @3xl:items-center @3xl:gap-6 @3xl:py-4"
      >
        <div className="flex min-w-0 items-center gap-4">
          <p className="flex shrink-0 items-baseline gap-1.5 leading-none">
            <span className="text-[40px] font-bold tracking-[-0.03em] tabular-nums @3xl:text-[44px]">
              {value}
            </span>
            {unit ? <span className="text-base font-semibold opacity-80">{unit}</span> : null}
          </p>
          <div className="flex min-w-0 flex-col items-start gap-1">
            <h2 className="text-[16px] leading-snug font-bold">{title}</h2>
            {period ? (
              <span className="bg-hero-foreground/15 rounded-full px-2.5 py-0.5 text-xs font-semibold">
                {period}
              </span>
            ) : null}
          </div>
        </div>
        <span aria-hidden className="bg-hero-foreground/25 hidden w-px self-stretch @3xl:block" />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-[14px] leading-snug">
          {pill ? (
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[13px] font-semibold",
                pill.tone === "danger"
                  ? "bg-danger-solid text-danger-solid-foreground"
                  : "bg-ink text-ink-foreground",
              )}
            >
              {pill.label}
            </span>
          ) : null}
          {shownNote ? <span>{shownNote}</span> : null}
        </div>
        <Link
          href={href}
          className="bg-surface text-accent-text hover:bg-surface-muted inline-flex min-h-11 shrink-0 items-center gap-1.5 self-start rounded-full px-5 text-sm font-bold shadow-sm @3xl:self-auto"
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
