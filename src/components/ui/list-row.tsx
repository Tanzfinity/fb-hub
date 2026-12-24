import * as React from "react";
import Link from "@/components/ui/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/feedback";

/** A row's status word as a pill (the board's priority rows): Critical, Overdue, High… */
export type RowStatus = {
  label: string;
  tone: NonNullable<React.ComponentProps<typeof Badge>["tone"]>;
};

/** The tinted circle behind a row icon, per tone (also used by rows that need more than one line). */
export const LIST_ICON_TONE = {
  accent: "bg-tint text-accent-text",
  danger: "bg-danger-tint text-danger",
  warning: "bg-warning-tint text-warning",
  neutral: "bg-neutral-tint text-neutral-foreground",
} as const;

const metaTone = {
  accent: "text-muted-foreground",
  danger: "text-danger font-semibold",
  warning: "text-warning font-semibold",
  neutral: "text-muted-foreground",
} as const;

/** The teal chevron at the end of a linked row. Decorative: the row's text names the link. */
export function RowChevron({ className }: { className?: string }) {
  return <ChevronRight aria-hidden className={cn("text-accent-text size-4 shrink-0", className)} />;
}

/**
 * The one list row used on the dashboard, the Action Centre and module lists: a status-tinted
 * icon, a bold title, a meta line and (when linked) a chevron. With `href` the whole row is the
 * link. Use one icon per list; the tone carries the status, the meta text says it in words.
 */
export function ListRow({
  href,
  icon: Icon,
  tone = "accent",
  title,
  meta,
  trailing,
  status,
  fullTitle = false,
  linkProps,
  className,
}: {
  href?: string;
  /** Extra link settings for a linked row, e.g. `{ prefetch: false }` when opening it acts. */
  linkProps?: Omit<React.ComponentProps<typeof Link>, "href" | "className" | "children">;
  /** Wrap the title instead of cutting it to one line, for text that must be read in full. */
  fullTitle?: boolean;
  icon: LucideIcon;
  tone?: keyof typeof LIST_ICON_TONE;
  title: React.ReactNode;
  meta?: React.ReactNode;
  trailing?: React.ReactNode;
  /**
   * The status in words, as a pill before the chevron. Use it on urgent rows so the tone is
   * never the only signal (a red icon alone does not say "Critical").
   */
  status?: RowStatus;
  className?: string;
}) {
  const body = (
    <>
      <span
        className={cn(
          "inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] [&_svg]:size-4",
          LIST_ICON_TONE[tone],
        )}
      >
        <Icon aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className={cn(
            "text-foreground text-sm font-semibold sm:text-[15px]",
            fullTitle ? "break-words" : "truncate",
          )}
        >
          {title}
        </span>
        {meta ? (
          <span
            className={cn(fullTitle ? "break-words" : "truncate", "text-[13px]", metaTone[tone])}
          >
            {meta}
          </span>
        ) : null}
      </span>
      {trailing}
      {status ? (
        <Badge data-slot="row-status" tone={status.tone}>
          {status.label}
        </Badge>
      ) : null}
      {href ? <RowChevron /> : null}
    </>
  );
  const rowClass = cn("flex min-h-14 items-center gap-3 px-4 py-3", className);
  if (!href) return <div className={rowClass}>{body}</div>;
  return (
    <Link
      {...linkProps}
      href={href}
      className={cn(rowClass, "hover:bg-surface-muted focus-visible:outline-offset-[-3px]")}
    >
      {body}
    </Link>
  );
}

/** Frame for a list of `ListRow`s: 20px corners like a card, a line border and dividers. Each child is put in its own `<li>`. */
export function ListRows({
  label,
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <ul
      aria-label={label}
      className={cn(
        "border-border bg-surface divide-border divide-y overflow-hidden rounded-(--radius-box) border",
        className,
      )}
    >
      {React.Children.map(children, (child) =>
        React.isValidElement(child) && child.type === "li" ? child : <li>{child}</li>,
      )}
    </ul>
  );
}
