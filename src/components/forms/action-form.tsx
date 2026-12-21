"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/core/action-result";
import { useNotice } from "./notices";
import { makeResetGuard } from "./keep-values";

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
  const formRef = useRef<HTMLFormElement>(null);
  const [guard] = useState(makeResetGuard);
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    form.addEventListener("reset", guard.onReset, { capture: true });
    return () => form.removeEventListener("reset", guard.onReset, { capture: true });
  }, [guard]);
  const [state, formAction] = useActionState(async (prev: ActionResult, fd: FormData) => {
    guard.clear();
    const result = await action(prev, fd);
    // A refused submit keeps what was typed (React would otherwise clear the fields).
    if (result.status === "error") guard.keepNext();
    if (notice && !hideSuccess && result.status === "success" && result.message) {
      notice(result.message);
    }
    if (result.status === "success") onSuccess?.();
    return result;
  }, {});
  return (
    <form ref={formRef} action={formAction} className={cn("flex flex-col gap-4", className)}>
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
