"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

/**
 * "Try again" on a part of the page that could not load: reads the page again in place, so the
 * scroll position and everything else on screen stay. The button keeps its place and focus.
 */
export function RetryButton({
  label,
  busyLabel,
  name,
}: {
  label: string;
  busyLabel: string;
  /** What it tries again, for screen readers ("Try again: Low stock"). */
  name: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="secondary"
      className="min-h-11"
      aria-label={pending ? busyLabel : name}
      aria-disabled={pending}
      onClick={() => {
        if (!pending) start(() => router.refresh());
      }}
    >
      {pending ? busyLabel : label}
    </Button>
  );
}
