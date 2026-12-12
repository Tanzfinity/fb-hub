import Link from "@/components/ui/link";
import { ArrowLeft } from "lucide-react";

/**
 * Consistent page heading: title, optional context line, description, actions and back link,
 * in a white card with a blue left edge (FINAL boards). The back link sits above the card.
 * `eyebrow` is shown as a quiet line under the title (place, date, version); the business
 * name is already in the top bar, so pages should not pass it.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  back,
  icon,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  /** A decorative icon in a square of the page accent (area dashboards). */
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      {back ? (
        <Link
          href={back.href}
          // 44px tall to tap; the negative margin keeps the header's spacing as it was.
          className="text-accent-text -my-3 inline-flex min-h-11 items-center gap-1 self-start text-sm font-semibold hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden />
          {back.label}
        </Link>
      ) : null}
      <div
        data-page-header-card
        className="bg-surface shadow-card relative flex flex-col gap-4 overflow-hidden rounded-[20px] border border-(--card-edge) py-5 pr-5 pl-6 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-[var(--page-accent,var(--primary))] sm:py-6 sm:pr-6 sm:pl-7 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="flex min-w-0 items-center gap-4">
          {icon ? (
            <span
              data-page-header-icon
              aria-hidden
              className="hidden size-[52px] shrink-0 items-center justify-center rounded-[14px] bg-[var(--page-accent)] text-white sm:flex [&_svg]:size-6"
            >
              {icon}
            </span>
          ) : null}
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-[26px] leading-tight font-bold tracking-[-0.025em] sm:text-[30px]">
              {title}
            </h1>
            {eyebrow ? (
              <p className="text-muted-foreground text-[13px] font-semibold">{eyebrow}</p>
            ) : null}
            {description ? <p className="text-muted-foreground max-w-2xl">{description}</p> : null}
          </div>
        </div>
        {actions ? (
          <div className="flex flex-wrap gap-2 lg:shrink-0 lg:flex-nowrap">{actions}</div>
        ) : null}
      </div>
    </div>
  );
}
