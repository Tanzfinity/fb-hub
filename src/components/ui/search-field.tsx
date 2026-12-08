import * as React from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input, Label } from "@/components/ui/form-controls";

/** Labelled search box with a leading icon. The caller supplies the (translated) label. */
export function SearchField({
  id,
  label,
  hideLabel = false,
  className,
  ...inputProps
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & {
  id: string;
  label: string;
  hideLabel?: boolean;
}) {
  return (
    <div className={cn("relative", className)}>
      <Label htmlFor={id} className={hideLabel ? "sr-only" : "mb-1.5 block"}>
        {label}
      </Label>
      <div className="relative">
        <Search
          aria-hidden
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2"
        />
        <Input id={id} type="search" className="rounded-full pl-10" {...inputProps} />
      </div>
    </div>
  );
}
