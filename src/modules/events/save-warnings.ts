/** Warnings shown after a booking is saved: codes only, never free text from the URL. */
export const SAVE_WARNINGS = ["templateNotApplied", "answersNotSaved"] as const;
export type SaveWarning = (typeof SAVE_WARNINGS)[number];

export function isSaveWarning(value: unknown): value is SaveWarning {
  return typeof value === "string" && (SAVE_WARNINGS as readonly string[]).includes(value);
}

/** One warning code for the redirect: lost answers matter most, then a template that did not apply. */
export function pickSaveWarning(f: {
  answersFailed: boolean;
  templateFailed: boolean;
}): SaveWarning | null {
  if (f.answersFailed) return "answersNotSaved";
  if (f.templateFailed) return "templateNotApplied";
  return null;
}

/** Where to go after saving a booking. */
export function savedDestination(base: string, eventId: string, warning: SaveWarning | null) {
  return `${base}/events/${eventId}?saved=1${warning ? `&warning=${warning}` : ""}`;
}
