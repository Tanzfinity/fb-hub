/**
 * Progress track (landing style): a pale rounded track with a blue-to-teal gradient fill.
 * Always pair it with the figures in text (e.g. "Checks done 0 of 1").
 */
export function ProgressTrack({
  value,
  max,
  label,
}: {
  value: number;
  max: number;
  label: string;
}) {
  const percent = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className="bg-chart-track h-2 w-full overflow-hidden rounded-full"
    >
      <div className="h-full rounded-full bg-(image:--strip-1)" style={{ width: `${percent}%` }} />
    </div>
  );
}
