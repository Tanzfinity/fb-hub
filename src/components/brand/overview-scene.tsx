import { cn } from "@/lib/utils";

/**
 * The Overview's landscape: our own abstract sky, two lines of hills and a lake, drawn from
 * the approved desktop board (08/12/2026). Purely decorative (hidden from assistive tech, no
 * title, no animation). Colours are the `--scene-*` tokens (the board's sky1, sky2, m1, m2 and
 * lake), which follow the app theme; `theme` pins one board's values instead. The sky fades
 * into the page ground, and the bottom of the drawing fades out so cards can sit over it.
 * Used only by the dashboard header.
 */
export function OverviewScene({
  theme,
  className,
}: {
  theme?: "light" | "dark";
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 1178 300"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className={cn(
        "pointer-events-none [mask-image:linear-gradient(to_bottom,black_70%,transparent)]",
        theme && `scene-${theme}`,
        className,
      )}
    >
      <defs>
        <linearGradient id="overview-scene-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--scene-sky-1)" }} />
          <stop offset=".55" style={{ stopColor: "var(--scene-sky-2)" }} />
          <stop offset="1" style={{ stopColor: "var(--background)" }} />
        </linearGradient>
      </defs>
      <rect width="1178" height="300" fill="url(#overview-scene-sky)" />
      <path
        d="M0 150 140 120 260 140 380 96 520 132 640 104 760 70 880 110 1000 84 1178 120V220H0z"
        style={{ fill: "var(--scene-hill-far)" }}
      />
      <path
        d="M0 178 180 150 330 170 470 140 640 168 800 130 960 160 1080 140 1178 156V230H0z"
        style={{ fill: "var(--scene-hill-near)" }}
      />
      <path d="M0 196h1178v104H0z" style={{ fill: "var(--scene-lake)" }} />
      <path
        d="M0 196C200 192 400 199 600 195s400 3 578-1"
        strokeWidth="3"
        fill="none"
        opacity=".6"
        style={{ stroke: "var(--scene-hill-near)" }}
      />
    </svg>
  );
}
