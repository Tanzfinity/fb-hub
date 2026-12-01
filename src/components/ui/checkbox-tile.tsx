import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/** Large, touch-friendly checkbox with a label and optional hint. Works without JavaScript. */
export function CheckboxTile({
  name,
  value,
  label,
  hint,
  defaultChecked,
  disabled,
  className,
}: {
  name: string;
  value: string;
  label: string;
  hint?: string;
  defaultChecked?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "group border-input bg-surface has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:outline-ring flex min-h-12 cursor-pointer items-center gap-3 rounded-sm border-[1.5px] px-3 py-2 has-focus-visible:outline-2 has-disabled:cursor-not-allowed has-disabled:opacity-60",
        className,
      )}
    >
      <input
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={defaultChecked}
        disabled={disabled}
        className="peer sr-only"
      />
      <span className="border-input peer-checked:border-primary peer-checked:bg-primary flex size-5 shrink-0 items-center justify-center rounded-[6px] border">
        <Check
          className="text-primary-foreground size-3.5 opacity-0 group-has-checked:opacity-100"
          aria-hidden
        />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-medium">{label}</span>
        {hint ? <span className="text-muted-foreground text-xs">{hint}</span> : null}
      </span>
    </label>
  );
}
