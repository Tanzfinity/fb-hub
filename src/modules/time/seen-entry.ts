/**
 * What a timesheet page showed for one entry, sent with a correction: a save from an older page is
 * refused when a colleague changed the entry since. The exact stored values, not the ones in the
 * form, which have no seconds.
 */
export type SeenEntry = {
  clockInAt: string;
  clockOutAt: string | null;
  breakMinutesOverride: number | null;
  managerNote: string | null;
};

export function seenEntry(e: SeenEntry): string {
  return JSON.stringify([e.clockInAt, e.clockOutAt, e.breakMinutesOverride, e.managerNote]);
}
