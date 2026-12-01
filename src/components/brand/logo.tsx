import { cn } from "@/lib/utils";

/** Original F&B Hub mark: a hub of three operational spokes inside a rounded square. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8", className)}>
      <rect width="32" height="32" rx="10" className="fill-primary" />
      <circle cx="16" cy="16" r="3.4" className="fill-accent" />
      <path
        d="M16 7.5v5M8.6 20.3l4.3-2.5M23.4 20.3l-4.3-2.5"
        strokeWidth="2.4"
        strokeLinecap="round"
        className="stroke-primary-foreground"
      />
    </svg>
  );
}

/** Wordmark: heavy "F&B" with a light "Hub" — the mixed-weight signature of the brand. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="font-display text-xl tracking-tight">
        <span className="font-extrabold">F&amp;B</span> <span className="font-light">Hub</span>
      </span>
    </span>
  );
}
