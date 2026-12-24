"use client";

import { Children, cloneElement, isValidElement, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A list longer than this shows this many rows, then "Show more (n)" (design 2026-12-23, §7). */
export const ROWS_SHOWN = 25;

/**
 * The rows of a list or a table body, 25 at a time. Every row stays in the page, so printing and
 * "find a record" links hold them all; the ones not shown yet are only hidden on screen.
 */
export function ShowMoreRows({
  as: Tag,
  columns = 1,
  step = ROWS_SHOWN,
  children,
  ...rest
}: {
  as: "ul" | "tbody";
  /** Table columns, so the button can span them. */
  columns?: number;
  step?: number;
} & React.HTMLAttributes<HTMLElement>) {
  const rows = Children.toArray(children).filter(isValidElement) as React.ReactElement<{
    className?: string;
  }>[];
  const [shown, setShown] = useState(step);
  const list = useRef<HTMLElement>(null);
  const total = rows.length;
  useEffect(() => {
    // A link to one row (#id) must find it, also far down the list.
    const id = window.location.hash.slice(1);
    const target = id ? document.getElementById(decodeURIComponent(id)) : null;
    if (!target || !list.current?.contains(target)) return;
    const frame = requestAnimationFrame(() => {
      setShown(total);
      requestAnimationFrame(() => target.scrollIntoView({ block: "center" }));
    });
    return () => cancelAnimationFrame(frame);
  }, [total]);
  const left = total - shown;
  const drawn = rows.map((row, i) =>
    i < shown
      ? row
      : cloneElement(row, {
          className: cn(
            row.props.className,
            "hidden",
            Tag === "ul" ? "print:list-item" : "print:table-row",
          ),
        }),
  );
  const more =
    left > 0 ? <MoreButton left={left} onClick={() => setShown(shown + step * 4)} /> : null;
  // The ref is the same element type family; React has no shared type for "ul or tbody".
  const props = { ...rest, ref: list as never };
  if (Tag === "ul")
    return (
      <ul {...props}>
        {drawn}
        {more ? <li className="px-5 py-3 print:hidden">{more}</li> : null}
      </ul>
    );
  return (
    <tbody {...props}>
      {drawn}
      {more ? (
        <tr className="print:hidden">
          <td colSpan={columns} className="px-5 py-3">
            {more}
          </td>
        </tr>
      ) : null}
    </tbody>
  );
}

function MoreButton({ left, onClick }: { left: number; onClick: () => void }) {
  const t = useTranslations("common");
  return (
    <Button type="button" variant="secondary" onClick={onClick}>
      {t("showMoreCount", { count: left })}
    </Button>
  );
}
