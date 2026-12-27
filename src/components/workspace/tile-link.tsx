import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

/** A card-sized link with an icon, a title and one line of detail (workspace home cards). */
export function TileLink({
  href,
  icon: Icon,
  tone = "primary",
  title,
  detail,
}: {
  href: string;
  icon: LucideIcon;
  tone?: "primary" | "warning";
  title: string;
  detail: string;
}) {
  return (
    <Link
      href={href}
      data-lift=""
      className="border-border bg-surface hover:bg-surface-muted flex h-full min-h-11 items-center gap-4 rounded-(--radius-box) border p-5"
    >
      <span
        className={cn(
          "flex size-12 shrink-0 items-center justify-center rounded-full",
          tone === "warning" ? "bg-warning/12" : "bg-neutral-tint",
        )}
      >
        <Icon
          className={cn("size-6", tone === "warning" ? "text-warning" : "text-primary")}
          aria-hidden
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="text-muted-foreground text-sm">{detail}</span>
      </span>
      <ChevronRight className="text-muted-foreground size-4" data-go aria-hidden />
    </Link>
  );
}
