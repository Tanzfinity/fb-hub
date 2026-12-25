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
 * Remembers what these controls show now; call the result after the reset to put it back. The
 * browser's reset sets a list to its first option and a tick box to how the page started, while
 * React's state (and what is sent next) stays the same.
 */
export function holdControlled(controls: Iterable<unknown>) {
  const held = [...(controls as Iterable<{ type: string; value: string; checked?: boolean }>)].map(
    (c) => ({ c, value: c.value, checked: c.checked }),
  );
  return () => {
    for (const { c, value, checked } of held) {
      if (c.type === "checkbox" || c.type === "radio") c.checked = checked;
      else c.value = value;
    }
  };
}
