/** Result returned by settings server actions to their forms. Messages are already translated. */
export type ActionResult = {
  status?: "success" | "error";
  message?: string;
  /** One-time invitation link (only returned when an invitation is created). */
  link?: string;
  /** A value shown once in the form (e.g. a revealed National Insurance number). */
  value?: string;
  /** Timestamp so repeated identical messages re-render. */
  at?: number;
};
