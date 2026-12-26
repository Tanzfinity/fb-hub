import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/**
 * `phoneFit` (Finance): on a phone, words wider than what is left beside 10 rem of text go under it, because beside
 * them the text would be broken in the middle of its words. Without it a row looks as it always did.
 */
const FIT_ROW = "flex-wrap gap-y-0.5 md:flex-nowrap";
const FIT_TEXT = "basis-40 md:basis-0";
const FIT_WORD = "max-w-full min-w-0 shrink break-words md:shrink-0";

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
  closeLabel,
  open,
  flush = false,
  phoneFit = false,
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
  /** Instead of "Close", where that word would mean something else. */
  closeLabel?: string;
  /** Open to start with. */
  open?: boolean;
  /** Holds more rows, not a form: no padding, and a line between them. */
  flush?: boolean;
  /** On a phone, long words go under the text. */
  phoneFit?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("common");
  const end = (
    <>
      {word ? (
        <span
          className={cn(
            "shrink-0 font-bold",
            phoneFit && FIT_WORD,
            alert && "text-(--danger-text)",
          )}
        >
          {word}
        </span>
      ) : null}
      <span aria-hidden className="text-accent-text shrink-0 font-bold print:hidden">
        <span className="[details[open]>summary_&]:hidden">{openLabel ?? t("openRow")}</span>
        <span className="hidden [details[open]>summary_&]:inline">
          {closeLabel ?? t("closeRow")}
        </span>
      </span>
    </>
  );
  return (
    <details id={id} open={open} className={cn("scroll-mt-24", className)}>
      <summary
        className={cn(
          "hover:bg-surface-muted flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 py-2 focus-visible:outline-offset-[-3px] [&::-webkit-details-marker]:hidden",
          phoneFit && FIT_ROW,
        )}
      >
        <span className={cn("flex min-w-0 flex-1 flex-col", phoneFit && FIT_TEXT)}>
          <span className="leading-[1.45] font-semibold break-words">{title}</span>
          {meta ? <span className="text-muted-foreground text-sm break-words">{meta}</span> : null}
        </span>
        {phoneFit ? (
          <span className="flex max-w-full min-w-0 items-center gap-3 md:shrink-0">{end}</span>
        ) : (
          end
        )}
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

/** A sum of money as text: "£1,234.50", "−£12". */
const isAmount = (v: React.ReactNode) => typeof v === "string" && /^[-−–]?£[\d,]+(\.\d+)?$/.test(v);

/** Facts about one record: the name on the left, the fact in bold on the right. */
export function FactRows({
  facts,
  phoneFit = false,
  className,
}: {
  /** Empty places are left out. */
  facts: (
    { label: React.ReactNode; value: React.ReactNode; alert?: boolean } | null | false | undefined
  )[];
  /** An amount stays in one piece and its name wraps. Any other fact wraps first, and breaks anywhere if it has to. */
  phoneFit?: boolean;
  className?: string;
}) {
  return (
    <dl className={cn("divide-border border-border divide-y border-t", className)}>
      {facts.map((f, i) =>
        f ? (
          <div key={i} className="flex items-start justify-between gap-6 px-5 py-2.5">
            <dt
              className={cn(
                "shrink-0",
                phoneFit && (isAmount(f.value) ? "shrink break-words" : "max-w-[60%] break-words"),
              )}
            >
              {f.label}
            </dt>
            <dd
              className={cn(
                "min-w-0 text-right font-semibold break-words",
                phoneFit && (isAmount(f.value) ? "shrink-0 whitespace-nowrap" : "wrap-anywhere"),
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
  phoneFit = false,
  children,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  word?: React.ReactNode;
  alert?: boolean;
  /** On a phone, long words go under the text. */
  phoneFit?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-14 flex-col gap-2 px-5 py-2.5 md:flex-row md:items-center md:gap-4">
      <div
        className={cn(
          "flex min-w-0 flex-1 items-center gap-3",
          phoneFit && cn(FIT_ROW, "flex-none md:flex-1"),
        )}
      >
        <div className={cn("min-w-0 flex-1", phoneFit && FIT_TEXT)}>
          <p className="leading-[1.45] font-semibold break-words">{title}</p>
          {meta ? <div className="text-muted-foreground text-sm break-words">{meta}</div> : null}
        </div>
        {word ? (
          <span
            className={cn(
              "shrink-0 font-bold",
              phoneFit && FIT_WORD,
              alert && "text-(--danger-text)",
            )}
          >
            {word}
          </span>
        ) : null}
      </div>
      {children}
    </div>
  );
}

/**
 * `className` for `FactRows phoneFit` where facts can be long (names, emails, addresses): on a phone a fact that does
 * not fit beside its name goes under it and has the whole line. From 768 px up nothing changes.
 */
export const FACT_UNDER =
  "max-md:[&>div]:flex-wrap max-md:[&>div]:gap-y-0.5 max-md:[&>div>dt]:max-w-full max-md:[&>div>dd]:ml-auto";
