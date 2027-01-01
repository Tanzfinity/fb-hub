import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/**
 * A table that may scroll sideways on small screens. It can take keyboard focus
 * (so the arrow keys scroll it) and is named for screen readers (WCAG 2.1.1).
 * Paper cannot scroll, so nothing is cut there: globals.css ("Tables on paper") makes the table fit.
 */
export function TableScroll({
  label,
  className,
  children,
}: {
  /** What the table shows; defaults to a generic "Table, scroll sideways". */
  label?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("common");
  return (
    <div
      role="region"
      aria-label={label ?? t("scrollTable")}
      tabIndex={0}
      className={cn(
        "focus-visible:outline-ring overflow-x-auto rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 print:overflow-visible",
        className,
      )}
    >
      {children}
    </div>
  );
}
