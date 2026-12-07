import * as React from "react";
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

/** The assistant surface: the only gradient border in the app (see DESIGN_SYSTEM). */
export const AI_SURFACE =
  "rounded-(--radius-card-phone) border-[1.5px] border-transparent sm:rounded-lg [background:linear-gradient(var(--ai-surface),var(--ai-surface))_padding-box,var(--ai-border)_border-box]";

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
