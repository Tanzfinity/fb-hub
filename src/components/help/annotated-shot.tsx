import Image from "next/image";
import { Maximize2 } from "lucide-react";
import type { Shot } from "@/help/guides";
import { cn } from "@/lib/utils";

/** A number in a plum circle, as on the screenshots. Used in the step text too. */
export function MarkerBadge({ n, className }: { n: number; className?: string }) {
  return (
    <span
      className={cn(
        "ring-surface inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-(--marker) text-xs font-bold text-(--marker-foreground) tabular-nums ring-2",
        className,
      )}
    >
      {n}
    </span>
  );
}

/**
 * A screenshot of the app with numbered boxes over the controls the step refers to.
 * The boxes are drawn in HTML (positions in % of the image), so they stay sharp at
 * any size. The step text says the same thing, so the markers are hidden from
 * screen readers.
 */
export function AnnotatedShot({
  shot,
  alt,
  enlargeLabel,
}: {
  shot: Shot;
  alt: string;
  enlargeLabel: string;
}) {
  const phone = shot.device === "phone";
  return (
    <figure className={cn("relative", phone ? "mx-auto w-full max-w-[300px]" : "w-full")}>
      <div
        className={cn(
          "bg-surface overflow-hidden",
          phone
            ? "border-ink rounded-[2rem] border-[10px] shadow-lg"
            : "border-border rounded-lg border shadow-md",
        )}
      >
        {phone ? null : (
          <div
            className="border-border bg-surface-muted flex h-7 items-center gap-1.5 border-b px-3"
            aria-hidden
          >
            <span className="bg-border size-2.5 rounded-full" />
            <span className="bg-border size-2.5 rounded-full" />
            <span className="bg-border size-2.5 rounded-full" />
          </div>
        )}
        <div className="relative">
          <Image
            src={shot.src}
            alt={alt}
            width={shot.width}
            height={shot.height}
            sizes={phone ? "300px" : "(min-width: 1024px) 760px, 92vw"}
            className="block h-auto w-full"
          />
          <div aria-hidden className="pointer-events-none absolute inset-0">
            {shot.markers.map((m) => (
              <div
                key={m.n}
                className="absolute rounded-md border-[3px] border-(--marker) shadow-[0_0_0_3px_rgb(255_255_255/0.7)]"
                style={{ left: `${m.x}%`, top: `${m.y}%`, width: `${m.w}%`, height: `${m.h}%` }}
              >
                <MarkerBadge
                  n={m.n}
                  className={cn(
                    "absolute shadow-md",
                    // Keep the number inside the frame when the box touches its edge.
                    m.x < 2 || m.y < 3 ? "top-0.5 left-0.5" : "-top-3 -left-3",
                  )}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
      <a
        href={shot.src}
        target="_blank"
        rel="noreferrer"
        className="text-muted-foreground hover:text-foreground mt-2 inline-flex items-center gap-1.5 text-xs underline-offset-2 hover:underline"
      >
        <Maximize2 className="size-3.5" aria-hidden />
        {enlargeLabel}
      </a>
    </figure>
  );
}
