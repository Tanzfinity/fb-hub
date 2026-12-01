import { cn } from "@/lib/utils";

/** Saffron diagonal ribbon — signature decorative shape for dark sections. */
export function Ribbon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 400 400"
      aria-hidden
      className={cn("pointer-events-none absolute", className)}
      preserveAspectRatio="none"
    >
      <path d="M120 0h90L400 190v90L120 0Z" className="fill-accent" />
      <path d="M0 250 250 0h40L0 290v-40Z" className="fill-highlight opacity-70" />
    </svg>
  );
}

/** Soft wave used to transition from a dark section into the page background. */
export function Wave({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1440 90"
      aria-hidden
      preserveAspectRatio="none"
      className={cn("block h-12 w-full sm:h-20", className)}
    >
      <path d="M0 40c240 45 480 55 720 30S1200 0 1440 30v60H0Z" className="fill-background" />
    </svg>
  );
}
