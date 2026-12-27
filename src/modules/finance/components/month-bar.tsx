import { getTranslations } from "next-intl/server";
import { AutoSubmitSelect } from "@/components/forms/auto-submit-select";
import { Label } from "@/components/ui/form-controls";
import { PreviousNext } from "@/components/ui/previous-next";
import { cn } from "@/lib/utils";
import { addMonths, formatMonth } from "../months";

/**
 * The month on show with its Previous and Next, and the property when there is a choice. Everything is in the
 * address, so Back works.
 */
export async function MonthBar({
  title,
  month,
  href,
  steps,
  last,
  properties,
  property,
  hidden = {},
  part,
}: {
  /** Defaults to the month in words. */
  title?: string;
  /** Left out for lists that do not go by month. */
  month?: string;
  href?: (month: string) => string;
  /** Previous and Next of something else than a month, with its `title`. */
  steps?: React.ComponentProps<typeof PreviousNext>;
  /** The latest month that can be opened. */
  last?: string;
  /** The choices of the property list; none with fewer than two. */
  properties?: { value: string; label: string }[];
  property?: string;
  /** Kept in the address when the property changes. */
  hidden?: Record<string, string>;
  /** A second list beside the property: the part of the business. */
  part?: { label: string; value: string; options: { value: string; label: string }[] };
}) {
  const choose = !!properties && properties.length > 1;
  const t = await getTranslations("finance");
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 print:hidden">
      {steps || (month && href) ? (
        <div className="flex flex-wrap items-center gap-3 max-sm:w-full">
          <h2 className="text-xl font-bold">{title ?? formatMonth(month!)}</h2>
          <PreviousNext
            {...(steps ?? {
              previous: { href: href!(addMonths(month!, -1)), label: t("previousMonth") },
              next:
                last && month! >= last
                  ? null
                  : { href: href!(addMonths(month!, 1)), label: t("nextMonth") },
            })}
          />
        </div>
      ) : null}
      {choose || part ? (
        <form
          method="get"
          className={cn("flex items-center gap-3 max-sm:w-full", part && "flex-wrap")}
        >
          {Object.entries(hidden).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          {choose ? (
            <span
              className={cn(
                "contents",
                part && "max-sm:flex max-sm:w-full max-sm:items-center max-sm:gap-3",
              )}
            >
              <Label htmlFor="finance-property" className="shrink-0">
                {t("propertyLabel")}
              </Label>
              <AutoSubmitSelect
                id="finance-property"
                name="property"
                defaultValue={property}
                className="min-w-0 flex-1 sm:w-60"
              >
                {properties.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </AutoSubmitSelect>
            </span>
          ) : null}
          {part ? (
            <span className="contents max-sm:flex max-sm:w-full max-sm:items-center max-sm:gap-3">
              <Label htmlFor="finance-part" className="shrink-0">
                {part.label}
              </Label>
              <AutoSubmitSelect
                id="finance-part"
                name="part"
                defaultValue={part.value}
                className="min-w-0 flex-1 sm:w-60"
              >
                {part.options.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </AutoSubmitSelect>
            </span>
          ) : null}
          <noscript>
            <button type="submit" className="underline">
              {t("show")}
            </button>
          </noscript>
        </form>
      ) : null}
    </div>
  );
}

export async function FootNote() {
  const t = await getTranslations("finance");
  return <p className="text-muted-foreground text-sm">{t("footNote")}</p>;
}
