"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/core/action-result";

/**
 * A form bound to a server action that returns an ActionResult.
 * Shows the success or error message the action returns above the fields.
 */
export function ActionForm({
  action,
  children,
  className,
  hideSuccess = false,
}: {
  action: (state: ActionResult, formData: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  className?: string;
  hideSuccess?: boolean;
}) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className={cn("flex flex-col gap-4", className)}>
      {state.status === "error" && state.message ? (
        <Alert tone="danger" key={state.at}>
          {state.message}
        </Alert>
      ) : null}
      {state.status === "success" && state.message && !hideSuccess ? (
        <Alert tone="success" key={state.at}>
          {state.message}
        </Alert>
      ) : null}
      {children}
    </form>
  );
}
