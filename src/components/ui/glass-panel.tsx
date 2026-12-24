import { cn } from "@/lib/utils";
import { useId } from "react";

/**
 * Clear-glass panel (board G1, owner 13/12/2026): almost transparent frosted glass with a white
 * edge, a sheen in the top-left corner and the soft blue shadow, and no coloured glows behind it.
 * Used as the page hero's right-hand visual for a short "next up" list.
 */
export function GlassPanel({
  kicker,
  title,
  count,
  children,
  footer,
  dense = false,
}: {
  kicker?: string;
  title: string;
  count?: number;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Tighter padding and spacing, for a panel inside a short hero (the Overview, 21/12/2026). */
  dense?: boolean;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "relative isolate overflow-hidden rounded-(--radius-panel) border border-(--panel-glass-edge) bg-(image:--panel-glass-fill) shadow-(--panel-glass-shadow) backdrop-blur-[16px] backdrop-saturate-150",
        dense ? "p-4" : "p-5 sm:p-6",
      )}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-(image:--panel-glass-sheen)"
      />
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          {kicker ? (
            <p className="text-accent-text text-xs font-bold tracking-[0.12em] uppercase">
              {kicker}
            </p>
          ) : null}
          <h2 id={id} className="text-lg leading-6 font-extrabold tracking-tight">
            {title}
          </h2>
        </div>
        {count !== undefined ? (
          <span
            data-glass-count
            className="bg-ink text-ink-foreground inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-2 text-sm font-extrabold tabular-nums"
          >
            {count}
          </span>
        ) : null}
      </div>
      <div className={cn("flex flex-col", dense ? "mt-2.5 gap-2" : "mt-4 gap-3")}>{children}</div>
      {footer ? <div className={cn("flex flex-col", dense ? "mt-2" : "mt-3")}>{footer}</div> : null}
    </section>
  );
}
