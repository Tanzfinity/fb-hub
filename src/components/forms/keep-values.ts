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
    onReset(e: Pick<Event, "preventDefault" | "stopImmediatePropagation">) {
      if (!keep) return;
      keep = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
  };
}
