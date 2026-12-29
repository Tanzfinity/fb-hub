"use client";

import { useEffect, useRef, useState } from "react";

/**
 * What a page showed when its form was filled in, sent with the save so an out-of-date page can be
 * refused. The page may be refreshed underneath (another form on it is saved): the fields people
 * filled in stay as they are, so this keeps the value they were based on. It moves on only when the
 * form resets after its own save. Read it in the action with `readSeen()`.
 */
export function SeenField({ name = "seen", value }: { name?: string; value: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [seen, setSeen] = useState(value);
  useEffect(() => {
    const input = ref.current;
    const form = input?.form;
    if (!input || !form) return;
    // Not reached when the save was refused: useKeptForm stops that reset.
    const renew = () => setSeen(input.dataset.now ?? "");
    form.addEventListener("reset", renew);
    return () => form.removeEventListener("reset", renew);
  }, []);
  return <input ref={ref} type="hidden" name={name} value={seen} data-now={value} />;
}
