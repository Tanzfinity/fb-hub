"use client";

import { useEffect, useRef } from "react";

/**
 * A hidden idempotency key (`clientId`) for a form. A retry after a lost response
 * sends the same key, so the server records once; once the form resets after a
 * save, a new key is made for the next entry.
 */
export function ClientIdField({ name = "clientId" }: { name?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = ref.current;
    const form = input?.form;
    if (!input || !form) return;
    // A hidden input's value is its attribute, so a form reset keeps the new key.
    const renew = () => {
      input.value = crypto.randomUUID();
    };
    renew();
    form.addEventListener("reset", renew);
    return () => form.removeEventListener("reset", renew);
  }, []);
  return <input ref={ref} type="hidden" name={name} />;
}
