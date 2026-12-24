import Link from "@/components/ui/link";
import { ArrowLeft } from "lucide-react";
import { PageHelp } from "@/components/help/page-help";

/**
 * The heading of the Taventra admin pages, in the landing-page style (plan 2026-12-13, boards APP1–APP5): a hero
 * panel with a white-to-sky wash, an optional `kicker` above the title (date · property) in small
 * blue capitals, a large title whose last word carries the blue-to-teal gradient, a description,
 * actions and a back link above the panel.
 * `eyebrow` is shown as a quiet line under the title (place, date, version); the business name is
 * already in the top bar, so pages should not pass it.
 * `visual` is a right-hand slot (the clear-glass "next up" panel); with it, the actions move under
 * the description so the visual has the right-hand column.
 */
export function AdminPageHeader({
  eyebrow,
  kicker,
  title,
  description,
  actions,
  back,
  icon,
  visual,
}: {
  eyebrow?: string;
  kicker?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  /** A decorative icon in a grey square (area dashboards). */
  icon?: React.ReactNode;
  visual?: React.ReactNode;
}) {
  const cut = title.lastIndexOf(" ") + 1;
  // The "?" (Phase A5) sits with the actions; it renders nothing on pages without a guide.
  const actionRow = (
    <div className="flex flex-wrap gap-2 empty:hidden lg:shrink-0 lg:flex-nowrap">
      {actions}
      <PageHelp />
    </div>
  );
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
        className="shadow-card relative flex flex-col gap-5 overflow-hidden rounded-[24px] border border-(--card-edge) bg-(image:--hero-wash) p-5 sm:px-[34px] sm:py-[30px] lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="flex min-w-0 items-center gap-4">
          {icon ? (
            <span
              data-page-header-icon
              aria-hidden
              className="bg-neutral-tint text-foreground hidden size-[52px] shrink-0 items-center justify-center rounded-[14px] sm:flex [&_svg]:size-6"
            >
              {icon}
            </span>
          ) : null}
          <div className="flex min-w-0 flex-col gap-2">
            {kicker ? (
              <p
                data-page-header-kicker
                className="text-accent-text text-xs font-bold tracking-[0.12em] uppercase"
              >
                {kicker}
              </p>
            ) : null}
            <h1 className="text-[30px] leading-[1.1] font-extrabold tracking-[-0.03em] break-words lg:text-[46px]">
              {title.slice(0, cut)}
              <span
                data-gradient-word="true"
                className="bg-(image:--gradient-word) bg-clip-text text-transparent forced-colors:text-[CanvasText]"
              >
                {title.slice(cut)}
              </span>
            </h1>
            {eyebrow ? (
              <p className="text-muted-foreground text-[13px] font-semibold">{eyebrow}</p>
            ) : null}
            {description ? (
              <p className="text-muted-foreground max-w-2xl sm:text-[17px]">{description}</p>
            ) : null}
            {visual ? <div className="pt-2 empty:hidden">{actionRow}</div> : null}
          </div>
        </div>
        {visual ? (
          <div data-page-header-visual className="min-w-0 lg:w-[420px] lg:shrink-0">
            {visual}
          </div>
        ) : (
          actionRow
        )}
      </div>
    </div>
  );
}
