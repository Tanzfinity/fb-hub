import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { downloadHref } from "@/lib/report-file/download-href";
import { REPORT_FORMATS } from "@/lib/report-file/model";
import { cn } from "@/lib/utils";

/**
 * A page of Finance as Excel, CSV or PDF. `href` is the file's address, with or without a query. A
 * download is always the plain second button, never the page's main one (owner, 01/01/2027).
 */
export async function DownloadMenu({
  href,
  name,
  atRight = false,
}: {
  href: string;
  name: string;
  /** The button is at the right of a phone's screen too, so the list opens to the left of it. */
  atRight?: boolean;
}) {
  const t = await getTranslations("reportsHub");
  return (
    <details className="group relative print:hidden">
      <summary
        className={cn(
          buttonVariants({ variant: "secondary" }),
          "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
        )}
      >
        {t("download")}
      </summary>
      <ul
        className={cn(
          "border-border bg-surface absolute top-full right-0 z-20 mt-1.5 min-w-44 rounded-(--radius-box) border p-1 shadow-lg",
          !atRight && "max-lg:right-auto max-lg:left-0",
        )}
      >
        {(["xlsx", "csv", "pdf"] as const satisfies readonly (typeof REPORT_FORMATS)[number][]).map(
          (f) => (
            <li key={f}>
              <a
                href={downloadHref(href, f)}
                download
                aria-label={t("downloadAs", { name, format: t(`formats.${f}`) })}
                className="hover:bg-surface-muted flex min-h-11 items-center justify-between gap-3 rounded-md px-3 text-base"
              >
                {t(`formats.${f}`)}
                <span className="text-muted-foreground text-sm">.{f}</span>
              </a>
            </li>
          ),
        )}
      </ul>
    </details>
  );
}
