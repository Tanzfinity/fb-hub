import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="card"
      className={cn("border-border bg-surface rounded-lg border shadow-md", className)}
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
      <div className={cn("flex flex-row flex-wrap items-start gap-3 p-5", className)} {...props}>
        <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1">{children}</div>
        <div className="shrink-0">{action}</div>
      </div>
    );
  }
  return (
    <div className={cn("flex flex-col gap-1 p-5", className)} {...props}>
      {children}
    </div>
  );
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn("text-base leading-6 font-bold", className)} {...props} />;
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-muted-foreground text-sm", className)} {...props} />;
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-5 pb-5", className)} {...props} />;
}
