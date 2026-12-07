import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconCircle } from "@/components/ui/icon-circle";

export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <table
      className={cn(
        "w-full border-separate border-spacing-0 text-sm tabular-nums sm:text-[15px]",
        className,
      )}
      {...props}
    />
  );
}

export function TableHeader(props: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <thead {...props} />;
}

export function TableBody(props: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody {...props} />;
}

/**
 * Body rows highlight on hover; the last row's cells have no bottom border. `tone="danger"`
 * tints a row outside a limit: pair it with a word in the row, never colour alone.
 */
export function TableRow({
  className,
  tone,
  ...props
}: React.HTMLAttributes<HTMLTableRowElement> & { tone?: "danger" }) {
  return (
    <tr
      className={cn(
        "hover:bg-tint/45 [&:last-child>:is(td,th)]:border-b-0",
        tone === "danger" && "bg-danger-tint hover:bg-danger-tint",
        className,
      )}
      {...props}
    />
  );
}

export function TableHead({
  className,
  scope = "col",
  ...props
}: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope={scope}
      className={cn(
        "bg-table-head text-muted-foreground px-3 py-[11px] text-left text-xs font-bold first:rounded-l-md last:rounded-r-md",
        className,
      )}
      {...props}
    />
  );
}

/** Row header: a body cell that names its row, without the header-row background. */
export function TableRowHead({
  className,
  scope = "row",
  ...props
}: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope={scope}
      className={cn("border-border border-b px-3 py-3 text-left font-semibold", className)}
      {...props}
    />
  );
}

export function TableCell({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("border-border border-b px-3 py-3", className)} {...props} />;
}

/** Icon circle with a bold title and a muted second line, for the first column of a table. */
export function ItemCell({
  icon,
  tone = "accent",
  title,
  subtitle,
  className,
}: {
  icon: LucideIcon;
  tone?: React.ComponentProps<typeof IconCircle>["tone"];
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <IconCircle icon={icon} tone={tone} size="sm" />
      <div className="min-w-0">
        <p className="text-foreground font-bold">{title}</p>
        {subtitle ? <p className="text-muted-foreground text-xs">{subtitle}</p> : null}
      </div>
    </div>
  );
}
