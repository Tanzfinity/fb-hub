"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/core/action-result";
import { useNotice } from "./notices";

/**
 * A form bound to a server action that returns an ActionResult.
 * Errors show above the fields. Success messages go to the workspace notice
 * area (so they survive the form disappearing), or inline outside a workspace.
 */
export function ActionForm({
  action,
  children,
  className,
  hideSuccess = false,
  onSuccess,
}: {
  action: (state: ActionResult, formData: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  className?: string;
  hideSuccess?: boolean;
  /** Called after a successful submit (client components only), e.g. to clear controlled inputs. */
  onSuccess?: () => void;
}) {
  const notice = useNotice();
  const [state, formAction] = useActionState(async (prev: ActionResult, fd: FormData) => {
    const result = await action(prev, fd);
    if (notice && !hideSuccess && result.status === "success" && result.message) {
      notice(result.message);
    }
    if (result.status === "success") onSuccess?.();
    return result;
  }, {});
  return (
    <form action={formAction} className={cn("flex flex-col gap-4", className)}>
      {state.status === "error" && state.message ? (
        <Alert tone="danger" key={state.at}>
          {state.message}
        </Alert>
      ) : null}
      {state.status === "success" && state.message && !hideSuccess && !notice ? (
        <Alert tone="success" key={state.at}>
          {state.message}
        </Alert>
      ) : null}
      {children}
    </form>
  );
}
