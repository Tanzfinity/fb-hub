/** Warnings shown after a booking is saved: codes only, never free text from the URL. */
export const SAVE_WARNINGS = [
  "templateNotApplied",
  "answersNotSaved",
  "answersAndTemplateFailed",
] as const;
export type SaveWarning = (typeof SAVE_WARNINGS)[number];

export function isSaveWarning(value: unknown): value is SaveWarning {
  return typeof value === "string" && (SAVE_WARNINGS as readonly string[]).includes(value);
}

/** One warning code for the redirect, naming every part that did not save. */
export function pickSaveWarning(f: {
  answersFailed: boolean;
  templateFailed: boolean;
}): SaveWarning | null {
  if (f.answersFailed && f.templateFailed) return "answersAndTemplateFailed";
  if (f.answersFailed) return "answersNotSaved";
  if (f.templateFailed) return "templateNotApplied";
  return null;
}

/** Where to go after saving a booking. */
export function savedDestination(base: string, eventId: string, warning: SaveWarning | null) {
  return `${base}/events/${eventId}?saved=1${warning ? `&warning=${warning}` : ""}`;
}
