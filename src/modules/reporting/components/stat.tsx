/** One figure on a report card, with an optional note under it. */
export function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string | null;
}) {
  return (
    <div className="border-border flex flex-col gap-1 rounded-md border p-3">
      <span className="text-muted-foreground text-sm">{label}</span>
      <span className="text-2xl font-extrabold tabular-nums">{value}</span>
      {note ? <span className="text-muted-foreground text-xs">{note}</span> : null}
    </div>
  );
}
