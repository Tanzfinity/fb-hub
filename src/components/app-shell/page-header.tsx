import Link from "@/components/ui/link";
import { ArrowLeft } from "lucide-react";
import { PageHelp } from "@/components/help/page-help";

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
  back,
  visual,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  /** What is next, under the title. Being moved into the pages themselves (plan, Task 10). */
  visual?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      {back ? (
        <Link
          href={back.href}
          // 44px tall to tap; the negative margin keeps the title close.
          className="text-accent-text -my-3 inline-flex min-h-11 items-center gap-1 self-start text-sm font-semibold hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden />
          {back.label}
        </Link>
      ) : null}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between lg:gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="text-[26px] leading-tight font-bold tracking-tight break-words lg:text-[32px]">
            {title}
          </h1>
          {eyebrow ? <p className="text-muted-foreground text-sm font-medium">{eyebrow}</p> : null}
          {description ? (
            <p className="text-muted-foreground max-w-3xl text-[15px]">{description}</p>
          ) : null}
        </div>
        {/* The "?" sits with the actions; it renders nothing on pages without a guide. Never wider
          than the title's side, so many buttons wrap instead of squeezing the title. */}
        <div className="flex flex-wrap items-center gap-2 empty:hidden lg:max-w-[60%] lg:justify-end">
          {actions}
          <PageHelp />
        </div>
      </div>
      {visual ? <div className="empty:hidden">{visual}</div> : null}
    </div>
  );
}
