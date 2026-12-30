"use client";

import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/core/action-result";
import { useNotice } from "./notices";
import { useKeptForm } from "./use-kept-form";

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
  errorInView = false,
  onSuccess,
  autoComplete,
  id,
}: {
  action: (state: ActionResult, formData: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  className?: string;
  hideSuccess?: boolean;
  /** For a long form: brings the error, above the fields, back on screen. */
  errorInView?: boolean;
  /** Called after a successful submit (client components only), e.g. to clear controlled inputs. */
  onSuccess?: () => void;
  /** "off" also stops a browser putting old answers back into a reloaded page. */
  autoComplete?: "off";
  /** For a button outside the form, in the head of the page. */
  id?: string;
}) {
  const notice = useNotice();
  const { state, formAction, formRef } = useKeptForm<ActionResult>(async (prev, fd) => {
    const result = await action(prev, fd);
    if (notice && !hideSuccess && result.status === "success" && result.message) {
      notice(result.message, result.next);
    }
    if (result.status === "success") onSuccess?.();
    return result;
  }, {});
  return (
    <form
      id={id}
      ref={formRef}
      action={formAction}
      autoComplete={autoComplete}
      className={cn("flex flex-col gap-4", className)}
    >
      {state.status === "error" && state.message ? (
        <Alert tone="danger" key={state.at}>
          {errorInView ? (
            <span ref={(text) => text?.scrollIntoView({ block: "center" })}>{state.message}</span>
          ) : (
            state.message
          )}
        </Alert>
      ) : null}
      {state.status === "success" && state.message && !hideSuccess && !notice ? (
        <Alert tone="success" key={state.at}>
          {state.message}
          {state.next ? (
            <>
              {" "}
              <Link href={state.next.href} className="font-semibold underline underline-offset-4">
                {state.next.label}
              </Link>
            </>
          ) : null}
        </Alert>
      ) : null}
      {state.status === "success" && state.warning ? (
        <Alert tone="warning" key={`w${state.at}`} className="basis-full sm:col-span-full">
          {state.warning}
        </Alert>
      ) : null}
      {children}
    </form>
  );
}
