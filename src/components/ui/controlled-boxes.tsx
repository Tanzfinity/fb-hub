"use client";

import * as React from "react";
import { useTypedEarly } from "./typed-early";

/** The plain boxes of Input and Textarea when a form drives them with `value` and `onChange`. */
export function ControlledInput({ ref, ...props }: React.ComponentProps<"input">) {
  return <input ref={useTypedEarly(ref, props.value)} {...props} />;
}

export function ControlledTextarea({ ref, ...props }: React.ComponentProps<"textarea">) {
  return <textarea ref={useTypedEarly(ref, props.value)} {...props} />;
}
