import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { AlertTriangle, CheckCircle2, Info, XCircle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconCircle } from "@/components/ui/icon-circle";

const badgeVariants = cva(
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold [&_svg]:size-3.5",
  {
    variants: {
      tone: {
        /*
         * Status pills: the board tint and text pairs (measured in contrast.test.ts). The public
         * site (.brand-navy) does not define the tint tokens, so it keeps its earlier pills.
         */
        neutral:
          "border-transparent bg-neutral-tint text-neutral-foreground [.brand-navy_&]:border-border [.brand-navy_&]:bg-surface-muted [.brand-navy_&]:text-muted-foreground",
        success:
          "border-transparent bg-success-tint text-success [.brand-navy_&]:border-success/28 [.brand-navy_&]:bg-success/8",
        warning:
          "border-transparent bg-warning-tint text-warning [.brand-navy_&]:border-warning/28 [.brand-navy_&]:bg-warning/8",
        danger:
          "border-transparent bg-danger-tint text-danger [.brand-navy_&]:border-danger/28 [.brand-navy_&]:bg-danger/8",
        info: "border-info/28 bg-info/8 text-info",
        leave: "border-leave/28 bg-leave/8 text-leave",
        accent: "border-transparent bg-tint text-tint-foreground",
        /** The most urgent items: soft red with bold text (Option A, owner 12/12/2026). */
        critical: "border-transparent bg-danger-tint text-danger font-bold",
        draft:
          "border-transparent bg-neutral-tint text-neutral-foreground [.brand-navy_&]:border-border [.brand-navy_&]:bg-surface-muted [.brand-navy_&]:text-muted-foreground",
        dueSoon: "border-transparent bg-warning-tint text-warning",
        overdue: "border-transparent bg-danger-tint text-danger",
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
  return <span data-badge="" className={cn(badgeVariants({ tone }), className)} {...props} />;
}

const statusTone = {
  done: "success",
  onTime: "success",
  dueSoon: "dueSoon",
  overdue: "overdue",
  critical: "critical",
  draft: "draft",
} as const;

export type Status = keyof typeof statusTone;

/**
 * Status pill from the design rules: a dot, a colour and always a word (Done, On time,
 * Due soon, Overdue, Critical, Draft). Pass the translated word as `label`.
 */
export function StatusBadge({
  status,
  label,
  className,
}: {
  status: Status;
  label: string;
  className?: string;
}) {
  return (
    <span
      data-badge=""
      className={cn(badgeVariants({ tone: statusTone[status] }), "py-1", className)}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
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
    info: "border-info/30 bg-info/9",
    success: "border-success/30 bg-success/9",
    warning: "border-warning/30 bg-warning/9",
    danger: "border-danger/30 bg-danger/9",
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
      className={cn("flex gap-3 rounded-[14px] border p-4 text-sm", toneClass, className)}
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
  icon?: LucideIcon;
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  return (
    <div data-slot="empty" className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      {Icon ? (
        <span data-slot="empty-icon">
          <IconCircle icon={Icon} size="lg" tone="accent" />
        </span>
      ) : null}
      <p className="text-[15px] font-bold">{title}</p>
      {body ? <p className="text-muted-foreground max-w-[36ch] text-sm">{body}</p> : null}
      {action}
    </div>
  );
}
