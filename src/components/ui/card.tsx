import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * 20px corners at every width (navy boards); light cards float on `--shadow-card`, dark cards on
 * the 1px `--card-edge`. The public site (`.brand-navy`) keeps its 16px cards.
 * Padding comes from `--card-pad` (16px, 24px from 640px) so one class such as `p-0` or `pb-2`
 * on a header or content block overrides it at every width.
 */
export function Card({
  className,
  raised = true,
  line,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  /** False for a card that stays flat on the computer app (`raised.css`). */
  raised?: boolean;
  /** A line round the card in a colour that says something; kept when raised. */
  line?: "success";
}) {
  return (
    <div
      data-slot="card"
      data-raised={raised ? "plain" : undefined}
      data-line={line}
      className={cn(
        "bg-surface shadow-card rounded-(--radius-box) border border-(--card-edge) [--card-pad:1rem] sm:[--card-pad:1.5rem] [.brand-navy_&]:rounded-lg",
        line === "success" && "border-success/40",
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({
  className,
  action,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  /** Right-hand slot, e.g. a period picker or a link. Wraps below the title on small screens. */
  action?: React.ReactNode;
}) {
  if (action) {
    return (
      <div
        data-slot="card-header"
        className={cn("flex flex-row flex-wrap items-start gap-3 p-(--card-pad)", className)}
        {...props}
      >
        <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1">{children}</div>
        <div className="shrink-0">{action}</div>
      </div>
    );
  }
  return (
    <div
      data-slot="card-header"
      className={cn("flex flex-col gap-1 p-(--card-pad)", className)}
      {...props}
    >
      {children}
    </div>
  );
}

/** `as="h1"` when the card is the whole page, as on the sign-in pages. */
export function CardTitle({
  as: Heading = "h2",
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement> & { as?: "h1" | "h2" }) {
  return (
    <Heading
      data-slot="card-title"
      className={cn("text-lg leading-6 font-semibold tracking-tight", className)}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-muted-foreground text-sm", className)} {...props} />;
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("px-(--card-pad) pt-(--card-body-pt,0px) pb-(--card-pad)", className)}
      {...props}
    />
  );
}
