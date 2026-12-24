import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const STRIP = {
  peach: "bg-box-peach",
  mauve: "bg-box-mauve",
  cream: "bg-box-cream",
} as const;

/**
 * The one box of the signed-in app (design 2026-12-23): white, thin edge, 14 px corners and a
 * title strip. A page has as few as it can (section 7), and never one inside another.
 */
export function Box({
  title,
  count,
  strip,
  action,
  footer,
  children,
  className,
}: {
  title: string;
  /** How many things are in the box, beside the title. */
  count?: number | string;
  /** The strip's soft colour. It is decoration: the title says what the box is. */
  strip?: keyof typeof STRIP;
  /** One link or button on the right of the strip. */
  action?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      data-box
      className={cn(
        "bg-surface shadow-card flex min-w-0 flex-col overflow-hidden rounded-(--radius-box) border border-(--card-edge)",
        className,
      )}
    >
      <div
        className={cn(
          "flex min-h-12 items-center gap-2 px-4 py-2 sm:px-5",
          strip ? STRIP[strip] : "border-border border-b",
        )}
      >
        <h2 id={id} className="min-w-0 text-base leading-snug font-bold break-words">
          {title}
        </h2>
        {count !== undefined ? (
          <span className="text-muted-foreground shrink-0 text-sm font-semibold tabular-nums">
            {count}
          </span>
        ) : null}
        {action ? <div className="ml-auto shrink-0">{action}</div> : null}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
      {footer ? <div className="border-border border-t px-4 py-2 sm:px-5">{footer}</div> : null}
    </section>
  );
}
