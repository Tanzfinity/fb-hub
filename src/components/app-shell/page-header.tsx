import Link from "@/components/ui/link";
import { ArrowLeft } from "lucide-react";
import { PageHelp } from "@/components/help/page-help";
import { cn } from "@/lib/utils";

/**
 * The one way back, to the page above this one; its words are that page's name. On a phone only:
 * on a computer the path above the title has it as a step (breadcrumbs.tsx, globals.css). Give
 * `back` to `PageHeader`; this part is for the few pages with no page header.
 */
export function BackLink({
  href,
  label,
  className,
}: {
  href: string;
  label: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      data-back=""
      // 44px tall to tap; the negative margin keeps the title close.
      className={cn(
        "text-accent-text -my-3 inline-flex min-h-11 items-center gap-1 self-start text-sm font-semibold hover:underline print:hidden",
        className,
      )}
    >
      <ArrowLeft className="size-4" aria-hidden />
      {label}
    </Link>
  );
}

/**
 * The top of every signed-in page (design 2026-12-23, section 7): one plain title, at most one
 * short line under it and the page's actions on the right. No panel and no picture. Today's date
 * and the property are not repeated here: the property picker is in the header.
 * `eyebrow` is a fact about the record on the page (place, date, version); `description` says
 * what the page is for. Give one of them.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  wideActions,
  back,
  visual,
}: {
  eyebrow?: string;
  title: string;
  /** Words, or a part that is still being read. */
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** The actions are not shown on phones, so they leave no gap there. */
  wideActions?: boolean;
  /** The page above this one, by its name. See `BackLink`. */
  back?: { href: string; label: string };
  /** What is next, under the title. Being moved into the pages themselves (plan, Task 10). */
  visual?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      {back ? <BackLink {...back} /> : null}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 lg:flex lg:items-center lg:gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1 lg:mr-4">
          <h1 className="text-[26px] leading-[1.15] font-bold tracking-[-0.02em] break-words lg:text-[32px]">
            {title}
          </h1>
          {eyebrow ? <p className="text-muted-foreground text-base">{eyebrow}</p> : null}
          {description ? (
            <p className="text-muted-foreground max-w-5xl text-base">{description}</p>
          ) : null}
        </div>
        {/* On a phone the "?" stays beside the title and the actions go under both; it renders
          nothing on pages without a guide. Actions are never wider than the title's side. */}
        {actions ? (
          <div
            className={cn(
              "order-last col-span-2 flex flex-wrap items-center gap-2 empty:hidden lg:order-none lg:max-w-[60%] lg:justify-end",
              wideActions && "max-md:hidden",
            )}
          >
            {actions}
          </div>
        ) : null}
        <PageHelp />
      </div>
      {visual ? <div className="empty:hidden">{visual}</div> : null}
    </div>
  );
}
