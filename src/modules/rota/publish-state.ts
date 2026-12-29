/** Why the week's Publish button cannot be pressed (words under rota.board.wait). */
export type PublishWait = "locked" | "dirty" | "empty";

/** What the Publish button says, and why it is grey. "All published" needs no reason. */
export function publishButton(week: {
  toPublish: number;
  /** Shifts already published this week. */
  published: number;
  dirty: boolean;
  locked: boolean;
}): { label: "publish" | "allPublished"; wait: PublishWait | null } {
  const waiting = week.toPublish > 0 || week.dirty;
  if (!waiting && week.published > 0) return { label: "allPublished", wait: null };
  return {
    label: "publish",
    wait: week.locked ? "locked" : week.dirty ? "dirty" : waiting ? null : "empty",
  };
}

/** What is still to do before the review window's button works (words under rota.board.wait). */
export function reviewWait(review: {
  blocked: boolean;
  /** A check needs a reason and this person may not give one: the window already says so. */
  noOverride: boolean;
  missing: boolean;
  unticked: boolean;
}): "blocked" | "reasons" | "tick" | null {
  if (review.blocked) return "blocked";
  if (review.noOverride) return null;
  if (review.missing) return "reasons";
  return review.unticked ? "tick" : null;
}
