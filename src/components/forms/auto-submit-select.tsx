"use client";

import { Select } from "@/components/ui/form-controls";

/** A select that saves as soon as a new option is chosen (its form still works without JavaScript via the button next to it). */
export function AutoSubmitSelect(props: React.ComponentProps<typeof Select>) {
  return (
    <Select
      {...props}
      onChange={(e) => {
        props.onChange?.(e);
        e.currentTarget.form?.requestSubmit();
      }}
    />
  );
}
