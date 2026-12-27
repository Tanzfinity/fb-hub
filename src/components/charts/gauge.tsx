import { cn } from "@/lib/utils";
import { SHADE } from "./frame";

/**
 * A percentage as a ring (small, for "Today at a glance"), a half circle, or a row of ten
 * pills (the food safety score, as on the mock-up: one pill per 10%). The figure is always
 * written as text; with no figure it shows "—".
 */
export function Gauge({
  value,
  label,
  noDataLabel,
  size,
  shape = "ring",
  caption,
  className,
}: {
  value: number | null;
  /** Names the figure for screen readers, e.g. "Checks done". */
  label: string;
  /** Said instead of a number when there is none, e.g. "No data". */
  noDataLabel: string;
  /** Width in CSS pixels. */
  size: number;
  shape?: "ring" | "semi" | "pill";
  /** Small text above the number (half circle and pills), e.g. "Done on time". */
  caption?: string;
  className?: string;
}) {
  const pct = value === null ? null : Math.min(Math.max(value, 0), 100);
  const text = pct === null ? "—" : `${Math.round(pct)}%`;
  const aria = pct === null ? `${label}: ${noDataLabel}` : `${label}: ${text}`;

  if (shape === "pill") {
    const on = pct === null ? 0 : Math.round(pct / 10);
    const gap = 6;
    const w = (240 - gap * 9) / 10;
    return (
      <svg
        viewBox="0 0 240 104"
        width={size}
        className={cn("block h-auto max-w-full", className)}
        role="img"
        aria-label={aria}
      >
        {caption ? (
          <text x={0} y={14} className="fill-muted-foreground text-[12px]">
            {caption}
          </text>
        ) : null}
        <text x={0} y={caption ? 52 : 40} className="fill-foreground text-[34px] font-semibold">
          {text}
        </text>
        {Array.from({ length: 10 }, (_, i) => (
          <rect
            key={i}
            data-segment={i < on ? "on" : "off"}
            x={i * (w + gap)}
            y={68}
            width={w}
            height={32}
            rx={w / 2}
            className={i < on ? "fill-chart-line" : "fill-chart-track"}
          />
        ))}
        {Array.from({ length: on }, (_, i) => (
          <rect
            key={i}
            data-shade
            aria-hidden
            x={i * (w + gap) + w * 0.22}
            y={72}
            width={w * 0.28}
            height={20}
            rx={w * 0.14}
            fill="#fff"
            opacity={0.34}
            className={SHADE}
          />
        ))}
      </svg>
    );
  }

  if (shape === "semi") {
    // Half circle from the left end (0%) over the top to the right end (100%).
    const r = 96;
    const angle = Math.PI * (1 - (pct ?? 0) / 100);
    const end = { x: 120 + r * Math.cos(angle), y: 120 - r * Math.sin(angle) };
    return (
      <svg
        viewBox="0 0 240 132"
        width={size}
        className={cn("block h-auto max-w-full", className)}
        role="img"
        aria-label={aria}
      >
        <path
          d="M24 120 A96 96 0 0 1 216 120"
          fill="none"
          className="stroke-chart-track"
          strokeWidth={22}
          strokeLinecap="round"
        />
        {pct ? (
          <path
            d={`M24 120 A96 96 0 0 1 ${end.x.toFixed(1)} ${end.y.toFixed(1)}`}
            fill="none"
            className="stroke-chart-line"
            strokeWidth={22}
            strokeLinecap="round"
          />
        ) : null}
        {/* A light along the ring, for the same length as its figure. */}
        {pct ? (
          <path
            data-shade
            aria-hidden
            d={`M24 120 A96 96 0 0 1 ${end.x.toFixed(1)} ${end.y.toFixed(1)}`}
            fill="none"
            stroke="#fff"
            strokeOpacity={0.34}
            strokeWidth={6}
            strokeLinecap="round"
            className={SHADE}
          />
        ) : null}
        {caption ? (
          <text x={120} y={86} textAnchor="middle" className="fill-muted-foreground text-[12px]">
            {caption}
          </text>
        ) : null}
        <text
          x={120}
          y={116}
          textAnchor="middle"
          className="fill-foreground text-[30px] font-extrabold"
        >
          {text}
        </text>
      </svg>
    );
  }

  const stroke = 6;
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      className={cn("block shrink-0", className)}
      role="img"
      aria-label={aria}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        className="stroke-chart-track"
        strokeWidth={stroke}
      />
      {pct ? (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          className="stroke-chart-line"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(length * pct) / 100} ${length}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      ) : null}
      {pct ? (
        <circle
          data-shade
          aria-hidden
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#fff"
          strokeOpacity={0.4}
          strokeWidth={stroke / 3}
          strokeLinecap="round"
          strokeDasharray={`${(length * pct) / 100} ${length}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className={SHADE}
        />
      ) : null}
      <text
        x="50%"
        y="50%"
        dominantBaseline="central"
        textAnchor="middle"
        className="fill-foreground text-[15px] font-bold"
      >
        {text}
      </text>
    </svg>
  );
}
