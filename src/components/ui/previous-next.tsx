import Link from "@/components/ui/link";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/** The rota's week buttons: white, a line round them, 44px to tap on a phone. */
const stepClass =
  "bg-surface border-border text-foreground hover:bg-surface-muted focus-visible:ring-ring inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border px-4 text-sm font-medium whitespace-nowrap shadow-xs focus-visible:ring-2 focus-visible:outline-none sm:h-10";

type Step = {
  href: string;
  /** For screen readers: what it moves to, starting with the word shown ("Previous week"). */
  label: string;
};

/**
 * Moving between days, weeks or months: "‹ Previous" and "Next ›", as on the rota. On a phone the
 * two share the row. Put the date beside it, not between them.
 */
export function PreviousNext({
  previous,
  next,
  className,
}: {
  previous: Step;
  next: Step;
  className?: string;
}) {
  const t = useTranslations("common");
  return (
    <div className={cn("grid grid-cols-2 gap-2 max-sm:w-full sm:flex", className)}>
      <Link href={previous.href} aria-label={previous.label} className={stepClass}>
        <span aria-hidden>‹</span>
        {t("previous")}
      </Link>
      <Link href={next.href} aria-label={next.label} className={stepClass}>
        {t("next")}
        <span aria-hidden>›</span>
      </Link>
    </div>
  );
}
