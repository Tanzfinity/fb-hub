"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { CircleHelp, X } from "lucide-react";
import Link from "@/components/ui/link";
import { getGuide, guideForPath } from "@/help/guides";

/**
 * The "?" in a page header (Phase A5): opens a side panel with the Help Centre guide for the page
 * the person is on, and a link to the full guide. Pages without a guide show no button.
 * Help text only; it never changes what anyone can see or do. It is never printed.
 * `guide` names another guide for a page whose address serves two audiences (the staff Home).
 */
export function PageHelp({ guide: slug }: { guide?: string }) {
  const pathname = usePathname();
  const guide = slug ? getGuide(slug) : guideForPath(pathname ?? "");
  const t = useTranslations("help");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal?.();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  if (!guide) return null;
  const g = (key: string) => `guides.${guide.slug}.${key}`;

  return (
    <>
      <button
        type="button"
        data-page-help
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="border-border bg-surface text-foreground hover:bg-neutral-tint focus-visible:ring-ring inline-flex size-11 shrink-0 items-center justify-center rounded-full border focus-visible:ring-2 focus-visible:outline-none print:hidden"
      >
        <CircleHelp className="size-5" aria-hidden />
        <span className="sr-only">{t("panel.open")}</span>
      </button>
      <dialog
        ref={ref}
        aria-labelledby={headingId}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          // A click on the dimmed page (the dialog box itself, outside the panel) closes it.
          if (e.target === e.currentTarget) setOpen(false);
        }}
        className="bg-surface text-foreground fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-md overflow-y-auto overscroll-contain p-0 shadow-[-12px_0_40px_var(--sheet-shadow)] backdrop:bg-[var(--sheet-backdrop,rgb(63_36_52/0.45))]"
      >
        <div className="flex flex-col gap-5 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-accent-text text-xs font-bold tracking-[0.12em] uppercase">
                {t("panel.kicker")}
              </p>
              <h2 id={headingId} className="text-xl font-bold">
                {t(g("title"))}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="hover:bg-neutral-tint focus-visible:ring-ring -mt-1 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:outline-none"
            >
              <X className="size-5" aria-hidden />
              <span className="sr-only">{t("panel.close")}</span>
            </button>
          </div>
          <p className="text-muted-foreground">{t(g("summary"))}</p>
          <ol className="flex flex-col gap-4">
            {guide.steps.map((step, i) => (
              <li key={step.key} className="flex gap-3">
                <span
                  aria-hidden
                  className="bg-neutral-tint flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold"
                >
                  {i + 1}
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="font-semibold">{t(g(`steps.${step.key}.title`))}</h3>
                  <p className="text-sm leading-6">
                    {stepBody(t.raw(g(`steps.${step.key}.body`)) as string)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <Link
            href={`/help/${guide.slug}`}
            className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
          >
            {t("panel.fullGuide")}
          </Link>
          <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
        </div>
      </dialog>
    </>
  );
}

/**
 * A guide step's text for the panel: the screenshot numbers (`<m>n</m>`) are dropped, with the
 * space before them, because the panel shows no screenshots; `<b>` becomes bold. Guide text
 * uses no other tags.
 */
export function stepBody(text: string): React.ReactNode[] {
  return text
    .replace(/\s*<m>\d+<\/m>/g, "")
    .split(/<b>(.*?)<\/b>/g)
    .map((part, i) =>
      i % 2 ? (
        <strong key={i} className="font-semibold">
          {part}
        </strong>
      ) : (
        part
      ),
    );
}
