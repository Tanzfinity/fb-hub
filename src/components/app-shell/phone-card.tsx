import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { PhoneIcon } from "./phone-icon";
import type { PhoneIconKey } from "./phone-icon-map";

/** The cards' three colours, in the pictures' order: mauve, cream, peach. */
const TONE = {
  mauve: "bg-box-mauve border-border",
  cream: "bg-(--phone-card-2) border-border",
  peach: "bg-accent text-accent-foreground border-accent",
};
export type PhoneCardTone = keyof typeof TONE;

/** Cards side by side that swipe, reaching the screen's edge; the next one always shows. */
export function PhoneCards({ children }: { children: ReactNode }) {
  return (
    <ul className="-mx-4 flex snap-x snap-mandatory scroll-px-4 [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1 min-[401px]:max-sm:-mx-6 min-[401px]:max-sm:scroll-px-6 min-[401px]:max-sm:gap-4 min-[401px]:max-sm:px-6 sm:-mx-8 sm:scroll-px-8 sm:gap-4 sm:px-8 [&::-webkit-scrollbar]:hidden">
      {children}
    </ul>
  );
}

/**
 * One card of the phone's first page: a name, a large number or a symbol, and up to three lines.
 * The whole card is one link to the page that holds the rest. Without `href` (part of it could not
 * be loaded, or it has a button of its own) its own link is inside.
 */
export function PhoneCard({
  name,
  tone,
  title,
  href,
  number,
  art,
  small = typeof number === "number" && number > 9,
  artClassName = small
    ? "top-[18px] -right-px h-[50px] w-[50px] min-[401px]:-right-[5px]"
    : "top-1.5 right-px h-[74px] w-[78px] min-[401px]:-right-px",
  children,
}: {
  /** For tests and focus. */
  name: string;
  tone: PhoneCardTone;
  title: ReactNode;
  href?: string;
  number?: ReactNode;
  /** A smaller number and drawing, so the two never meet: from two digits on. */
  small?: boolean;
  art: PhoneIconKey;
  artClassName?: string;
  children?: ReactNode;
}) {
  const inside = (
    <>
      <h3 className="relative leading-[1.22] font-semibold">{title}</h3>
      {/* The number and the drawing share this height, under the title however long it is; the
          lines sit at the foot. */}
      <span
        className={cn(
          "relative block min-h-[4.75rem] flex-1 leading-[1.14] font-semibold tracking-[-0.034em] tabular-nums",
          small ? "pt-2 text-[2rem]" : "text-[2.75rem]",
        )}
      >
        {number}
        <PhoneIcon name={art} className={cn("absolute", artClassName)} />
      </span>
      {children}
    </>
  );
  const look = cn(
    "relative flex min-h-[188px] w-full flex-col rounded-(--radius-box) border px-[9px] pt-[11px] pb-[9px] min-[401px]:px-[13px]",
    TONE[tone],
  );
  return (
    <li data-phone-card={name} className="flex w-[8.75rem] shrink-0 snap-start min-[401px]:w-40">
      {href ? (
        <Link
          href={href}
          className={cn(look, "transition-transform duration-150 motion-safe:active:scale-98")}
        >
          {inside}
        </Link>
      ) : (
        <div className={look}>{inside}</div>
      )}
    </li>
  );
}

/** A line of a card: its name on the left, its number on the right. */
export function PhoneCardLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="relative flex flex-wrap items-baseline justify-between gap-x-1 text-xs leading-[1.3125rem] font-medium min-[401px]:text-[0.8125rem]">
      <span className="text-muted-foreground">{label}</span>{" "}
      <span className="text-foreground ml-auto font-bold whitespace-nowrap tabular-nums">
        {children}
      </span>
    </span>
  );
}

/** Words in place of a card's numbers. */
export const PHONE_CARD_WORDS = "relative block text-[0.8125rem] leading-[1.35] font-medium";
