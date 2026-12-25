import { cn } from "@/lib/utils";

/**
 * A small radio group drawn as large tiles (44 px or more), for a choice of two or three.
 * Works without JavaScript; pass `onChange` to react to the choice in a client form.
 */
export function ChoiceTiles({
  name,
  legend,
  options,
  value,
  onChange,
  className,
}: {
  name: string;
  legend: string;
  options: { value: string; label: string }[];
  value: string;
  onChange?: (value: string) => void;
  className?: string;
}) {
  return (
    <fieldset className={cn("flex flex-col gap-2", className)}>
      <legend className="mb-2 text-sm font-semibold">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map((o) => (
          <label
            key={o.value}
            className="border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex min-h-12 cursor-pointer items-center gap-3 rounded-sm border-[1.5px] px-3 py-2 text-sm font-semibold has-focus-visible:outline-2"
          >
            <input
              data-controlled={value === o.value}
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange?.(o.value)}
              className="accent-primary size-4 shrink-0"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
