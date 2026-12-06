import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-0.5 text-xs font-medium [&_svg]:size-3.5",
  {
    variants: {
      tone: {
        neutral: "bg-surface-muted text-muted-foreground",
        success: "bg-success/12 text-success",
        warning: "bg-warning/12 text-warning",
        danger: "bg-danger/12 text-danger",
        info: "bg-info/12 text-info",
        leave: "bg-leave/12 text-leave",
        accent: "bg-accent/15 text-foreground",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

/** Status badge. Always pass readable text — never rely on colour alone. */
export function Badge({
  className,
  tone,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

const alertIcons = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: XCircle,
} as const;

/**
 * Inline banner for persistent messages (errors, confirmations). By default it is a live
 * region (danger: role="alert", others: role="status"). Pass `live={false}` for a stored state
 * shown on page load (e.g. the last sync failed), so screen readers do not announce it on
 * every visit.
 */
export function Alert({
  tone = "info",
  title,
  children,
  className,
  live = true,
}: {
  tone?: keyof typeof alertIcons;
  title?: string;
  children?: React.ReactNode;
  className?: string;
  live?: boolean;
}) {
  const Icon = alertIcons[tone];
  const toneClass = {
    info: "border-info/30 bg-info/8",
    success: "border-success/30 bg-success/8",
    warning: "border-warning/30 bg-warning/8",
    danger: "border-danger/30 bg-danger/8",
  }[tone];
  const iconClass = {
    info: "text-info",
    success: "text-success",
    warning: "text-warning",
    danger: "text-danger",
  }[tone];

  return (
    <div
      role={live ? (tone === "danger" ? "alert" : "status") : undefined}
      className={cn("flex gap-3 rounded-md border p-4 text-sm", toneClass, className)}
    >
      <Icon className={cn("mt-0.5 size-5 shrink-0", iconClass)} aria-hidden />
      <div className="flex flex-col gap-1">
        {title ? <p className="text-foreground font-medium">{title}</p> : null}
        {children ? <div className="text-foreground/90">{children}</div> : null}
      </div>
    </div>
  );
}

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden
      className={cn("bg-surface-muted animate-pulse rounded-md", className)}
      {...props}
    />
  );
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      {Icon ? (
        <div className="bg-surface-muted flex size-12 items-center justify-center rounded-full">
          <Icon className="text-muted-foreground size-6" />
        </div>
      ) : null}
      <p className="font-medium">{title}</p>
      {body ? <p className="text-muted-foreground max-w-sm text-sm">{body}</p> : null}
      {action}
    </div>
  );
}
