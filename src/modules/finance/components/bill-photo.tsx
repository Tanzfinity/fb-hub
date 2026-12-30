"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TintBox } from "@/components/ui/tint-box";
import { cn } from "@/lib/utils";

/** How large the page is drawn, against the width of its box. */
const SIZES = [1, 1.5, 2, 3];

export type BillPage = { url: string | null; pdf: boolean };

/** One page, turned a quarter at a time. The box takes the turned page's shape, so nothing is cut off. */
function Page({
  url,
  alt,
  size,
  turns,
}: {
  url: string;
  alt: string;
  size: number;
  turns: number;
}) {
  const [shape, setShape] = useState<{ w: number; h: number } | null>(null);
  const side = turns % 2 === 1;
  const known = shape ?? { w: 3, h: 4 };
  return (
    <div
      className="relative mx-auto"
      style={{
        width: `${size * 100}%`,
        aspectRatio: side ? `${known.h} / ${known.w}` : `${known.w} / ${known.h}`,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a private file behind a signed link */}
      <img
        src={url}
        alt={alt}
        ref={(img) => {
          // It may be there before this script is.
          if (img?.complete && img.naturalWidth && !shape)
            setShape({ w: img.naturalWidth, h: img.naturalHeight });
        }}
        onLoad={(e) =>
          setShape({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
        }
        className="absolute top-1/2 left-1/2 max-w-none"
        style={{
          width: side ? `${(known.w / known.h) * 100}%` : "100%",
          transform: `translate(-50%, -50%) rotate(${turns * 90}deg)`,
        }}
      />
    </div>
  );
}

/** The photo of a bill beside what is typed: its pages, larger, and turned. Every part works with the keyboard. */
export function BillPhoto({ pages, className }: { pages: BillPage[]; className?: string }) {
  const t = useTranslations("finance.bills.photo");
  const [at, setAt] = useState(0);
  const [size, setSize] = useState(0);
  const [turns, setTurns] = useState<Record<number, number>>({});
  const page = pages[at] ?? pages[0];
  const n = pages.indexOf(page) + 1;
  const go = (to: number) => {
    setAt(to);
    setSize(0);
  };
  const image = page.url && !page.pdf;
  return (
    <TintBox
      heading="h2"
      tone="mauve"
      title={t("title")}
      count={t("pageOf", { n, of: pages.length })}
      className={className}
    >
      <div className="border-border border-t p-4">
        {image ? (
          <div
            tabIndex={0}
            role="region"
            aria-label={t("region", { n })}
            className={cn(
              "border-border bg-surface-muted focus-visible:outline-ring overflow-auto rounded-md border focus-visible:outline-2",
              size > 0 && "max-h-[75vh]",
            )}
          >
            <Page
              key={at}
              url={page.url!}
              alt={t("alt", { n })}
              size={SIZES[size]}
              turns={turns[at] ?? 0}
            />
          </div>
        ) : page.url ? (
          <p>
            {t("pdf")}{" "}
            <a
              href={page.url}
              target="_blank"
              rel="noreferrer"
              className="text-accent-text inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
            >
              {t("openPdf")}
            </a>
          </p>
        ) : (
          <p>{t("gone")}</p>
        )}
      </div>
      {image || pages.length > 1 ? (
        <div className="border-border flex flex-wrap gap-2 border-t px-4 py-3">
          {pages.length > 1 ? (
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={at === 0}
                onClick={() => go(at - 1)}
              >
                <ChevronLeft aria-hidden className="size-4" />
                {t("previous")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={at >= pages.length - 1}
                onClick={() => go(at + 1)}
              >
                {t("next")}
                <ChevronRight aria-hidden className="size-4" />
              </Button>
            </>
          ) : null}
          {image ? (
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={size === SIZES.length - 1}
                onClick={() => setSize(size + 1)}
              >
                <ZoomIn aria-hidden className="size-4" />
                {t("bigger")}
              </Button>
              {size > 0 ? (
                <Button type="button" variant="secondary" onClick={() => setSize(size - 1)}>
                  <ZoomOut aria-hidden className="size-4" />
                  {t("smaller")}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                onClick={() => setTurns({ ...turns, [at]: ((turns[at] ?? 0) + 1) % 4 })}
              >
                <RotateCw aria-hidden className="size-4" />
                {t("turn")}
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
    </TintBox>
  );
}
