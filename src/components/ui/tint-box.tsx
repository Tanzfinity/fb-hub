import { cn } from "@/lib/utils";

/** The three strip colours of the approved picture (tokens in globals.css, light and dark). */
export type BoxTone = "peach" | "mauve" | "cream";
const TONE: Record<BoxTone, string> = {
  peach: "bg-box-peach",
  mauve: "bg-box-mauve",
  cream: "bg-box-cream",
};

/**
 * The box of the owner's picture (design 2026-12-23, section 8): white, one thin line round it, a
 * tinted strip with the name and its count on the right. Rows inside draw their own top line.
 */
export function TintBox({
  title,
  count,
  tone,
  headClassName,
  className,
  children,
  ...rest
}: {
  title: string;
  /** Beside the name, quiet: "5", "3 of 7". */
  count?: React.ReactNode;
  tone: BoxTone;
  headClassName?: string;
} & Omit<React.ComponentProps<"section">, "title">) {
  return (
    <section
      {...rest}
      className={cn(
        "border-border bg-surface flex min-w-0 flex-col rounded-(--radius-box) border",
        className,
      )}
    >
      <h3
        className={cn(
          "flex justify-between gap-3 rounded-t-[13px] px-5 py-3.5 text-[17px] leading-[1.45] font-bold",
          TONE[tone],
          headClassName,
        )}
      >
        {title}
        {count !== undefined ? (
          <span className="text-muted-foreground font-semibold tabular-nums">{count}</span>
        ) : null}
      </h3>
      {children}
    </section>
  );
}
