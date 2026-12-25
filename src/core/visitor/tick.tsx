/** A tick box with an optional quiet line under it, for the set-up forms of the website screens. */
export function Tick({
  id,
  name,
  checked,
  label,
  hint,
}: {
  /** Start of the hint's id, so that two forms on a page stay apart. */
  id: string;
  name: string;
  checked: boolean;
  label: string;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          name={name}
          defaultChecked={checked}
          aria-describedby={hint ? `${id}-${name}-hint` : undefined}
          className="size-5 shrink-0"
        />
        {label}
      </label>
      {hint ? (
        <p id={`${id}-${name}-hint`} className="text-muted-foreground text-sm">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
