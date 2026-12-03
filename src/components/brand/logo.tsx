import { cn } from "@/lib/utils";

/**
 * Original Taventra Hub mark: a hub with three spokes forming a "T" inside a
 * rounded square (the amber hub sits where the spokes meet).
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8", className)}>
      <rect width="32" height="32" rx="10" className="fill-primary" />
      <circle cx="16" cy="11.5" r="3.2" className="fill-accent" />
      <path
        d="M8.5 11.5h3.6M23.5 11.5h-3.6M16 15.6v8.4"
        strokeWidth="2.4"
        strokeLinecap="round"
        className="stroke-primary-foreground"
      />
    </svg>
  );
}

/** Wordmark: heavy "Taventra" with a light "Hub" — the mixed-weight signature of the brand. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="font-display text-xl tracking-tight">
        <span className="font-extrabold">Taventra</span> <span className="font-light">Hub</span>
      </span>
    </span>
  );
}
