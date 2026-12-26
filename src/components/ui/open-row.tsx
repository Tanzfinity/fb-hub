import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/**
 * On a phone, words wider than what is left beside 10 rem of text go under it: beside them the text would be broken
 * in the middle of its words.
 */
const ROW = "flex flex-wrap items-center gap-x-3 gap-y-0.5 md:flex-nowrap";
const ROW_TEXT = "min-w-0 flex-1 basis-40 md:basis-0";
const ROW_WORD = "max-w-full min-w-0 font-bold break-words md:shrink-0";

/**
 * A row that opens in place (design 2026-12-23, section 7): bold words, a quiet line, and Open or
 * Close on the right. What is inside stays in the page when it is closed, so typed words are kept
 * and a form sends the same fields. Put rows inside `OpenRows`, in a tinted box.
 */
export function OpenRow({
  id,
  title,
  meta,
  word,
  alert = false,
  openLabel,
  open,
  flush = false,
  className,
  children,
}: {
  id?: string;
  title: React.ReactNode;
  meta?: React.ReactNode;
  /** One word about the row, before Open: "Missing", "4 people". */
  word?: React.ReactNode;
  /** The word is red: late, missing or wrong. */
  alert?: boolean;
  /** Says what opening it does, in place of "Open": "Start a plan". */
  openLabel?: string;
  /** Open to start with. */
  open?: boolean;
  /** Holds more rows, not a form: no padding, and a line between them. */
  flush?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("common");
  return (
    <details id={id} open={open} className={cn("scroll-mt-24", className)}>
      <summary
        className={cn(
          "hover:bg-surface-muted min-h-14 cursor-pointer list-none px-5 py-2 focus-visible:outline-offset-[-3px] [&::-webkit-details-marker]:hidden",
          ROW,
        )}
      >
        <span className={cn("flex flex-col", ROW_TEXT)}>
          <span className="leading-[1.45] font-semibold break-words">{title}</span>
          {meta ? <span className="text-muted-foreground text-sm break-words">{meta}</span> : null}
        </span>
        <span className="flex max-w-full min-w-0 items-center gap-3 md:shrink-0">
          {word ? (
            <span className={cn(ROW_WORD, alert && "text-(--danger-text)")}>{word}</span>
          ) : null}
          <span aria-hidden className="text-accent-text shrink-0 font-bold print:hidden">
            <span className="[details[open]>summary_&]:hidden">{openLabel ?? t("openRow")}</span>
            <span className="hidden [details[open]>summary_&]:inline">{t("closeRow")}</span>
          </span>
        </span>
      </summary>
      <div
        className={cn(
          "border-border border-t",
          flush ? "divide-border bg-surface-muted divide-y pl-4" : "px-5 pt-4 pb-5",
        )}
      >
        {children}
      </div>
    </details>
  );
}

/** Rows with a line between them, for inside a tinted box. */
export function OpenRows({ className, children }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "divide-border border-border divide-y overflow-hidden rounded-b-[13px] border-t",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** The padded part of a tinted box that is not rows: a form or a few lines. */
export function BoxBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("border-border flex flex-col gap-4 border-t px-5 pt-4 pb-5", className)}
      {...props}
    />
  );
}

/** Facts about one record: the name on the left, the fact in bold on the right. */
export function FactRows({
  facts,
  className,
}: {
  /** Empty places are left out. */
  facts: (
    { label: React.ReactNode; value: React.ReactNode; alert?: boolean } | null | false | undefined
  )[];
  className?: string;
}) {
  return (
    <dl className={cn("divide-border border-border divide-y border-t", className)}>
      {facts.map((f, i) =>
        f ? (
          <div key={i} className="flex items-start justify-between gap-6 px-5 py-2.5">
            {/* The fact gets narrower first, never narrower than its longest word: an amount stays in one piece. */}
            <dt className="break-words">{f.label}</dt>
            <dd
              className={cn(
                "max-w-[70%] min-w-min shrink-[999] text-right font-semibold break-words",
                f.alert && "text-(--danger-text)",
              )}
            >
              {f.value}
            </dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

/**
 * A row with its own buttons: what it is and one word, then the buttons beside it (under it on a
 * phone). For lists where each row is decided in place.
 */
export function ActionRow({
  title,
  meta,
  word,
  alert = false,
  children,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  word?: React.ReactNode;
  alert?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-14 flex-col gap-2 px-5 py-2.5 md:flex-row md:items-center md:gap-4">
      <div className={cn("min-w-0 md:flex-1", ROW)}>
        <div className={ROW_TEXT}>
          <p className="leading-[1.45] font-semibold break-words">{title}</p>
          {meta ? <div className="text-muted-foreground text-sm break-words">{meta}</div> : null}
        </div>
        {word ? (
          <span className={cn(ROW_WORD, alert && "text-(--danger-text)")}>{word}</span>
        ) : null}
      </div>
      {children}
    </div>
  );
}
