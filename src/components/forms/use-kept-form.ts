"use client";

import { useActionState, useCallback, useState } from "react";
import { useKeep } from "./use-keep";
import { clearPasswords, makeResetGuard, restoreControlled } from "./keep-values";

type Refusable = { status?: string; error?: unknown; fieldErrors?: unknown };

/** An ActionResult that failed, or a state that names an error or the fields to correct. */
const wasRefused = (s: Refusable) =>
  s.status === "error" || Boolean(s.error) || Boolean(s.fieldErrors);

/**
 * useActionState for a form people fill in. React clears a form whenever its action returns:
 * - refused: the reset is cancelled, so what was typed stays (passwords are still cleared);
 * - accepted: the form clears, and lists and tick boxes that follow React state
 *   (`data-controlled`, set by Select) are put back to what the state says.
 * - not answered (the connection went): as refused, with a message that says so.
 * Give the returned `formRef` to the `<form>`. Use this or ActionForm, never useActionState alone
 * (src/components/forms/controlled.test.ts).
 */
export function useKeptForm<S extends Refusable>(
  action: (state: Awaited<S>, formData: FormData) => S | Promise<S>,
  initial: Awaited<S>,
) {
  const keep = useKeep();
  const [guard] = useState(makeResetGuard);
  const formRef = useCallback(
    (form: HTMLFormElement | null) => {
      if (!form) return;
      const onReset = (e: Event) => {
        if (e.target !== form) return;
        if (guard.onReset(e)) clearPasswords(form.elements);
        else queueMicrotask(() => restoreControlled(form.querySelectorAll("[data-controlled]")));
      };
      form.addEventListener("reset", onReset, { capture: true });
      return () => form.removeEventListener("reset", onReset, { capture: true });
    },
    [guard],
  );
  const [state, formAction, pending] = useActionState<S, FormData>(async (prev, fd) => {
    guard.clear();
    const result = await keep(async () => await action(prev, fd));
    if (wasRefused(result)) guard.keepNext();
    return result;
  }, initial);
  return { state, formAction, formRef, pending };
}
