/** Result returned by settings server actions to their forms. Messages are already translated. */
export type ActionResult = {
  status?: "success" | "error";
  message?: string;
  /** One-time invitation link (only returned when an invitation is created). */
  link?: string;
  /** Timestamp so repeated identical messages re-render. */
  at?: number;
};
