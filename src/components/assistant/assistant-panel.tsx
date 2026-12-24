import * as React from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";

/** The assistant's spark mark. Decorative. */
export function SparkMark() {
  return (
    <span className="bg-hero inline-flex size-9 shrink-0 items-center justify-center rounded-[11px]">
      <svg viewBox="0 0 24 24" className="fill-hero-foreground size-4" aria-hidden="true">
        <path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9z" />
      </svg>
    </span>
  );
}

/**
 * The board's Manager Assistant mark (Overview card and the Assistant pages): a turquoise
 * sparkle in a white circle with a soft ring. Decorative.
 */
export function AssistantMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "bg-surface text-accent-text ring-surface-muted inline-flex size-12 shrink-0 items-center justify-center rounded-full ring-[5px] md:size-16 md:ring-[6px]",
        className,
      )}
    >
      <Sparkles aria-hidden className="size-6 md:size-7" />
    </span>
  );
}

/**
 * The board's mint waves in the bottom-right corner of a Manager Assistant card. Decorative;
 * the card needs `relative isolate overflow-hidden`.
 */
export function AssistantWaves({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 640 120"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className={cn(
        "pointer-events-none absolute right-0 bottom-0 -z-10 h-28 w-3/5 lg:h-full lg:w-1/2",
        className,
      )}
    >
      <path d="M90 120C220 70 330 20 460 30s140 30 180-10v100z" className="fill-ai-wave-1" />
      <path d="M220 120c120-40 220-70 300-60s90 20 120 0v60z" className="fill-ai-wave-2" />
    </svg>
  );
}

/** The answer mode as a tint pill ("Practice mode" or "AI answers are on"), always in words. */
export function ModePill({ label }: { label: string }) {
  return (
    <span className="bg-tint text-tint-foreground rounded-full px-2.5 py-0.5 text-xs font-bold">
      {label}
    </span>
  );
}

/** The assistant surface: the only gradient border in the app (see DESIGN_SYSTEM). */
export const AI_SURFACE =
  "rounded-(--radius-box) border-[1.5px] border-transparent [background:linear-gradient(var(--ai-surface),var(--ai-surface))_padding-box,var(--ai-border)_border-box]";

/**
 * Manager Assistant panel: the only surface with a gradient border and the spark mark. Shows
 * the "Practice mode" label, `InsightLine`s (recorded facts with their source) as children and
 * a question box that opens the assistant page with `?q=` filled in. Presentational only: the
 * page that renders it supplies the translated labels and the lines.
 */
export function AssistantPanel({
  title,
  practiceLabel,
  questionLabel,
  askLabel,
  askHref,
  children,
  className,
}: {
  title: string;
  practiceLabel: string;
  questionLabel: string;
  askLabel: string;
  askHref: string;
  children?: React.ReactNode;
  className?: string;
}) {
  const id = React.useId();
  return (
    <section
      aria-labelledby={`${id}-title`}
      className={cn("flex flex-col gap-4 p-4 sm:p-6", AI_SURFACE, className)}
    >
      <div className="flex flex-wrap items-center gap-3">
        <SparkMark />
        <h2 id={`${id}-title`} className="text-lg font-extrabold tracking-tight">
          {title}
        </h2>
        <span className="bg-tint text-tint-foreground rounded-full px-2.5 py-0.5 text-xs font-bold">
          {practiceLabel}
        </span>
      </div>
      {children ? <ul className="flex flex-col gap-2">{children}</ul> : null}
      <form action={askHref} method="get" className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <label htmlFor={`${id}-q`} className="text-[13px] font-bold">
            {questionLabel}
          </label>
          <Input id={`${id}-q`} name="q" type="text" autoComplete="off" />
        </div>
        <Button type="submit" variant="accent">
          {askLabel}
        </Button>
      </form>
    </section>
  );
}
