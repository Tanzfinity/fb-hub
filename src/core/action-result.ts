/** Result returned by settings server actions to their forms. Messages are already translated. */
export type ActionResult = {
  status?: "success" | "error";
  message?: string;
  /** One-time invitation link (only returned when an invitation is created). */
  link?: string;
  /** Saved, but something needs a look: stays in the form until the next submit. */
  warning?: string;
  /** Where to go next, shown as a link in the confirmation message. */
  next?: { href: string; label: string };
  /** A value shown once in the form (e.g. a revealed National Insurance number). */
  value?: string;
  /** Structured result for client components (e.g. the rota board's review). */
  data?: unknown;
  /** The failure may pass (timeout, lost connection): offline queues keep the record. */
  retry?: boolean;
  /** Timestamp so repeated identical messages re-render. */
  at?: number;
};
