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
  heading: Heading = "h3",
  description,
  action,
  raised = false,
  className,
  children,
  ...rest
}: {
  title: string;
  /** Beside the name, quiet: "5", "3 of 7". */
  count?: React.ReactNode;
  tone: BoxTone;
  /** `h2` when the box is a section of the page itself. */
  heading?: "h2" | "h3";
  /** One quiet line under the strip. */
  description?: React.ReactNode;
  /** One link or button on the right of the strip. */
  action?: React.ReactNode;
  /** Soft 3D from 768 px (`raised.css`): only the two to four boxes a page is about. */
  raised?: boolean;
} & Omit<React.ComponentProps<"section">, "title">) {
  const counted =
    count !== undefined ? (
      <span
        className={cn(
          "text-muted-foreground font-semibold tabular-nums",
          // A sentence wraps beside the name; a number never does.
          typeof count === "number" || (typeof count === "string" && count.length <= 16)
            ? "shrink-0"
            : "min-w-min text-right",
        )}
      >
        {count}
      </span>
    ) : null;
  return (
    <section
      {...rest}
      data-raised={raised ? tone : undefined}
      className={cn(
        "border-border bg-surface flex min-w-0 flex-col rounded-(--radius-box) border",
        className,
      )}
    >
      <div
        className={cn(
          "flex items-center justify-between gap-3 rounded-t-[13px] px-5 py-3.5 text-[17px] leading-[1.45] font-bold",
          TONE[tone],
          action && "flex-wrap gap-y-1 py-2",
        )}
      >
        {action ? (
          // A long name keeps room for its words: on a phone the button moves under it instead.
          <div className="flex min-w-0 flex-1 basis-44 items-center gap-3">
            <Heading className="min-w-0 break-words">{title}</Heading>
            {counted}
          </div>
        ) : (
          <>
            {/* Never broken inside a word for a long count. */}
            <Heading className="min-w-min break-words">{title}</Heading>
            {counted}
          </>
        )}
        {action ? <div className="ml-auto shrink-0 text-base">{action}</div> : null}
      </div>
      {description ? (
        <p className="text-muted-foreground border-border border-t px-5 py-3 text-[15px]">
          {description}
        </p>
      ) : null}
      {children}
    </section>
  );
}
