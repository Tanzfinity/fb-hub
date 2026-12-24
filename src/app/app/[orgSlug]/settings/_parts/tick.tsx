/** One thing to tick in a list: a plain square and its words, 44px tall. Works without JavaScript. */
export function Tick({
  name,
  value,
  label,
  hint,
  required,
  defaultChecked,
  disabled,
}: {
  name: string;
  value: string;
  label: string;
  hint?: string;
  required?: boolean;
  defaultChecked?: boolean;
  disabled?: boolean;
}) {
  return (
    <label className="has-disabled:text-muted-foreground flex min-h-11 cursor-pointer items-start gap-3 py-2.5 has-disabled:cursor-not-allowed">
      <input
        type="checkbox"
        name={name}
        value={value}
        required={required}
        defaultChecked={defaultChecked}
        disabled={disabled}
        className="accent-primary mt-0.5 size-5 shrink-0"
      />
      <span className="flex min-w-0 flex-col">
        <span className="break-words">{label}</span>
        {hint ? <span className="text-muted-foreground text-sm">{hint}</span> : null}
      </span>
    </label>
  );
}
