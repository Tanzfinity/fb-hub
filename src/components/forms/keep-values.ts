/**
 * React resets a form's uncontrolled fields whenever its action returns, even when the
 * server refused the submit. This guard cancels that one reset after a refusal, so people
 * keep what they typed. Listen in the capture phase so field-level "reset" listeners
 * (photo pickers, supplier pickers) are skipped too.
 */
export function makeResetGuard() {
  let keep = false;
  return {
    keepNext() {
      keep = true;
    },
    clear() {
      keep = false;
    },
    /** True when the reset was cancelled. */
    onReset(e: Pick<Event, "preventDefault" | "stopImmediatePropagation">) {
      if (!keep) return false;
      keep = false;
      e.preventDefault();
      e.stopImmediatePropagation();
      return true;
    },
  };
}

/** A refused form keeps what was typed, but never a password. */
export function clearPasswords(controls: Iterable<unknown>) {
  for (const c of controls as Iterable<{ type?: string; value?: string }>)
    if (c.type === "password") c.value = "";
}

/**
 * After a reset, shows what React's state says. The browser's reset sets a list to its first
 * option and a tick box to how the page started, while the state (and what is sent next) stays
 * the same. The state is read from `data-controlled`, which React keeps up to date, not from the
 * screen: some forms empty their own state when they are reset.
 */
export function restoreControlled(controls: Iterable<unknown>) {
  for (const c of controls as Iterable<{
    type: string;
    value: string;
    checked?: boolean;
    dataset: { controlled?: string };
  }>) {
    const state = c.dataset.controlled ?? "";
    if (c.type === "checkbox" || c.type === "radio") c.checked = state === "true";
    else c.value = state;
  }
}
