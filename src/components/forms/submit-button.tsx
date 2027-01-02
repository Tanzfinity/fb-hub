"use client";

import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Submit button that does nothing and shows progress while the form is pending. It is marked
 * `aria-disabled` then, not `disabled`: a browser takes the focus away from a disabled button, and
 * a keyboard or screen reader would be back at the top of the page after every save.
 */
export function SubmitButton({ children, className, onClick, ...props }: ButtonProps) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      size="lg"
      aria-busy={pending}
      aria-disabled={pending || undefined}
      className={cn("aria-disabled:pointer-events-none aria-disabled:opacity-50", className)}
      // Enter in a field presses this button too, so this also stops a second save from there.
      onClick={(e) => (pending ? e.preventDefault() : onClick?.(e))}
      {...props}
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
      {children}
    </Button>
  );
}
