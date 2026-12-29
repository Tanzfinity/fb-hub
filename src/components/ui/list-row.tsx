import * as React from "react";
import Link from "@/components/ui/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/feedback";
import { ShowMoreRows } from "@/components/ui/show-more";
import { TintBox, type BoxTone } from "@/components/ui/tint-box";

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
 * The one list row of the signed-in app, as in the approved Kitchen picture: a bold title, a quiet
 * line under it and one word on the right (red when it is late, urgent or wrong). No symbols. With
 * `href` the whole row is the link.
 */
export function ListRow({
  href,
  tone = "accent",
  title,
  meta,
  trailing,
  status,
  word,
  fullTitle = false,
  phoneFit = false,
  linkProps,
  className,
}: {
  href?: string;
  /** Extra link settings for a linked row, e.g. `{ prefetch: false }` when opening it acts. */
  linkProps?: Omit<React.ComponentProps<typeof Link>, "href" | "className" | "children">;
  /** Wrap the title instead of cutting it to one line, for text that must be read in full. */
  fullTitle?: boolean;
  /** On a phone, a long status or `trailing` goes under the text (as on `OpenRow`). */
  phoneFit?: boolean;
  /** Colours the quiet line; the words say what is wrong. */
  tone?: keyof typeof metaTone;
  title: React.ReactNode;
  meta?: React.ReactNode;
  trailing?: React.ReactNode;
  /** The status in words, on the right. */
  status?: RowStatus;
  /** "Open" or "Edit" at the end of a linked row, as on `OpenRow`. Decorative: the title names the link. */
  word?: string;
  className?: string;
}) {
  const body = (
    <>
      <span className={cn("flex min-w-0 flex-1 flex-col", phoneFit && "basis-40 md:basis-0")}>
        <span
          className={cn(
            "text-foreground leading-[1.45] font-semibold",
            fullTitle ? "break-words" : "truncate",
          )}
        >
          {title}
        </span>
        {meta ? (
          <span className={cn(fullTitle ? "break-words" : "truncate", "text-sm", metaTone[tone])}>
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
      {word ? (
        <span aria-hidden className="text-accent-text shrink-0 font-bold print:hidden">
          {word}
        </span>
      ) : null}
    </>
  );
  const rowClass = cn(
    "flex min-h-14 items-center gap-3 px-5 py-2",
    phoneFit && "flex-wrap gap-y-1 md:flex-nowrap",
    className,
  );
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

/**
 * The box for a list of `ListRow`s. With a `title` it has the tinted strip and the count on the
 * right, so the page needs no heading above it. Each child is put in its own `<li>`; a list over
 * 25 rows shows 25 and "Show more".
 */
export function ListRows({
  label,
  title,
  id,
  count,
  tone = "peach",
  description,
  action,
  raised,
  className,
  children,
}: {
  label?: string;
  title?: string;
  /** On the box, for links to this list. */
  id?: string;
  count?: React.ReactNode;
  tone?: BoxTone;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** As on `TintBox`. */
  raised?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const rows = (
    <ShowMoreRows
      as="ul"
      aria-label={label ?? title}
      id={title ? undefined : id}
      data-raised={title || raised === false ? undefined : "plain"}
      className={
        title
          ? "divide-border border-border divide-y overflow-hidden rounded-b-[13px] border-t"
          : cn(
              "border-border bg-surface divide-border divide-y overflow-hidden rounded-(--radius-box) border",
              className,
            )
      }
    >
      {React.Children.map(children, (child) =>
        React.isValidElement(child) && child.type === "li" ? child : <li>{child}</li>,
      )}
    </ShowMoreRows>
  );
  if (!title) return rows;
  return (
    <TintBox
      heading="h2"
      id={id}
      title={title}
      count={count}
      tone={tone}
      description={description}
      action={action}
      raised={raised}
      className={className}
    >
      {rows}
    </TintBox>
  );
}
