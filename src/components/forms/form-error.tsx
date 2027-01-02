"use client";

import { Alert } from "@/components/ui/feedback";
import { bringIntoView } from "./into-view";

const show = (el: HTMLElement | null) => {
  if (el) bringIntoView(el, window.innerHeight);
};

/**
 * Why a form was refused, above its fields. It comes into view and takes the focus when it would
 * appear off screen. Give it a `key` that changes with each answer, so a second refusal shows too.
 */
export function FormError({ children }: { children: React.ReactNode }) {
  return (
    <Alert tone="danger">
      <span ref={show} tabIndex={-1} className="outline-none">
        {children}
      </span>
    </Alert>
  );
}
