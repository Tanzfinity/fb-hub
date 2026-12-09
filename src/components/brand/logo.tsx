import { cn } from "@/lib/utils";

/**
 * Original Taventra Hub mark: a hub with three spokes forming a "T" inside a
 * rounded square (the turquoise hub sits where the spokes meet).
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

/**
 * Wordmark: heavy "Taventra" with "Hub". On the navy sidebar ("sidebar") "Hub" is turquoise and
 * bold, as on the approved boards; elsewhere it is light. "Hub" is always shown.
 */
export function Logo({
  className,
  tone = "default",
  compact,
}: {
  className?: string;
  tone?: "default" | "sidebar";
  /** A smaller wordmark (the phone header). */
  compact?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span
        className={cn(
          "font-display tracking-tight",
          compact ? "text-lg" : tone === "sidebar" ? "text-2xl" : "text-xl",
        )}
      >
        <span className="font-extrabold">Taventra</span>{" "}
        <span className={tone === "sidebar" ? "text-accent font-bold" : "font-light"}>Hub</span>
      </span>
    </span>
  );
}
