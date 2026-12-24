import { cn } from "@/lib/utils";

/**
 * Taventra Hub mark (owner's leaf concept, 09/12/2026): three turquoise leaves forming a "T" —
 * a bright crown leaf over two deeper ones, the left arm and the stem. Transparent background,
 * so it sits on the navy sidebar, the public header and light pages alike. Decorative: the
 * wordmark or a label always names the product.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8", className)}>
      <path
        d="M0.8 15.2C2.9 9.2 8.4 5.3 16 5.2C13.6 10.1 8.8 13.9 0.8 15.2Z"
        className="fill-logo-leaf-deep"
      />
      <path
        d="M18.9 10.6C12.8 13.2 6.7 19.4 7.2 25.6C7.5 29.1 10.1 31 12.6 30.1C15.7 29 17.4 24.6 17.7 19.7C17.9 15.9 18.3 12.8 18.9 10.6Z"
        className="fill-logo-leaf-deep"
      />
      <path
        d="M9.6 14.6C10.6 6.9 15.8 1.2 22.6 1.2C28 1.2 31.6 2.7 31.3 5.3C31 8.3 25.4 10.6 18.6 11.6C14.8 12.2 11.7 13.1 9.6 14.6Z"
        className="fill-logo-leaf"
      />
    </svg>
  );
}

/**
 * Wordmark: bold "Taventra" with "Hub" in turquoise. On the navy sidebar and the phone header
 * ("sidebar") "Taventra" is white and "Hub" the bright turquoise, as on the owner's logo; on
 * light pages "Taventra" takes the text colour and "Hub" the readable teal. "onDark" is the
 * sidebar colouring at the standard size (the words have their own colour tokens, so no look
 * recolours the logo), for navy panels outside the app (the landing header,
 * the sign-in panel).
 */
export function Logo({
  className,
  tone = "default",
  compact,
}: {
  className?: string;
  tone?: "default" | "sidebar" | "onDark";
  /** A smaller wordmark (the phone header). */
  compact?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark className={compact ? "size-7" : undefined} />
      <span
        className={cn(
          "font-display font-bold tracking-tight",
          tone === "default" && "text-logo-word",
          compact ? "text-lg" : tone === "sidebar" ? "text-2xl" : "text-xl",
        )}
      >
        Taventra{" "}
        <span className={tone === "default" ? "text-logo-hub" : "text-logo-hub-bright"}>Hub</span>
      </span>
    </span>
  );
}
