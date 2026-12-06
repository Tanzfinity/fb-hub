import Image from "next/image";
import { CalendarClock, Hammer } from "lucide-react";
import { Badge } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import { lettermark, type Integration } from "./integrations";

/**
 * The vendor's logo on a fixed light plate (dark logos stay readable in dark mode), or a
 * lettermark in design tokens when there is no official file.
 */
export function IntegrationLogo({
  integration,
  alt,
  className,
}: {
  integration: Integration;
  alt: string;
  className?: string;
}) {
  if (!integration.logo)
    return (
      <div
        className={cn(
          "bg-accent/15 text-accent-text flex items-center justify-center rounded-md text-3xl font-bold tracking-tight",
          className,
        )}
        role="img"
        aria-label={alt}
      >
        <span aria-hidden>{lettermark(integration.name)}</span>
      </div>
    );
  return (
    <div className={cn("bg-logo-plate border-border rounded-md border p-4", className)}>
      <div className="relative size-full">
        {/* Local SVGs skip the image optimiser (next/image docs: `unoptimized` for SVG). */}
        <Image src={integration.logo} alt={alt} fill unoptimized className="object-contain" />
      </div>
    </div>
  );
}

/** "In development" or "Planned": always words with an icon, never colour alone. */
export function IntegrationStatusBadge({
  status,
  label,
}: {
  status: Integration["status"];
  label: string;
}) {
  return status === "in_development" ? (
    <Badge tone="info">
      <Hammer aria-hidden />
      {label}
    </Badge>
  ) : (
    <Badge tone="neutral">
      <CalendarClock aria-hidden />
      {label}
    </Badge>
  );
}
