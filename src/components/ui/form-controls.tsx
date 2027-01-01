import * as React from "react";
import { Label as LabelPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

import { ControlledInput, ControlledTextarea } from "./controlled-boxes";

export { Select } from "./select";

export function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      className={cn("text-foreground text-[13px] font-semibold", className)}
      {...props}
    />
  );
}

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  // Driven by state: also keeps what is typed while the page is still starting.
  const Box = props.value !== undefined && props.onChange ? ControlledInput : "input";
  return (
    <Box
      className={cn(
        "border-input bg-surface text-foreground placeholder:text-muted-foreground aria-invalid:border-danger focus-visible:border-primary flex h-11 w-full rounded-sm border-[1.5px] px-4 text-base transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-2 sm:text-[15px]",
        className,
      )}
      {...props}
    />
  );
}

/** Label + control + helper text + error, wired for accessibility. */
export function Field({
  id,
  label,
  hint,
  error,
  optionalLabel,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  optionalLabel?: string;
  children: React.ReactElement<React.InputHTMLAttributes<HTMLInputElement>>;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>
        {label}
        {optionalLabel ? (
          <span className="text-muted-foreground ml-1 font-normal">({optionalLabel})</span>
        ) : null}
      </Label>
      {React.cloneElement(children, {
        id,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
      } as React.InputHTMLAttributes<HTMLInputElement>)}
      {hint ? (
        <p id={hintId} className="text-muted-foreground text-sm">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-danger text-sm font-semibold" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Textarea({
  className,
  ...props
}: React.ComponentProps<"textarea">) {
  const Box = props.value !== undefined && props.onChange ? ControlledTextarea : "textarea";
  return (
    <Box
      className={cn(
        "border-input bg-surface text-foreground placeholder:text-muted-foreground focus-visible:border-primary aria-invalid:border-danger flex min-h-28 w-full rounded-sm border-[1.5px] px-4 py-3 text-base disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-2 sm:text-[15px]",
        className,
      )}
      {...props}
    />
  );
}
