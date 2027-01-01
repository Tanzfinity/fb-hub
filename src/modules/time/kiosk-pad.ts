import { tellStuck } from "@/lib/stuck";

/** Pure helpers for the clock-in tablet (PIN pad, actions, timers). */

export type KioskState = "in" | "break" | "out";
export type KioskAction = "in" | "break_start" | "break_end" | "out";

export const PIN_LENGTH = 4;

export function addDigit(pin: string, digit: string): string {
  if (!/^\d$/.test(digit) || pin.length >= PIN_LENGTH) return pin;
  return pin + digit;
}

/** What someone can do next, most likely first. */
export function kioskActions(state: KioskState): KioskAction[] {
  if (state === "out") return ["in"];
  if (state === "break") return ["break_end", "out"];
  return ["break_start", "out"];
}

/** 102 → "1:42" */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function workedFor(sinceIso: string, now: number): { hours: number; minutes: number } {
  const minutes = Math.max(0, Math.floor((now - new Date(sinceIso).getTime()) / 60000));
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

/**
 * Runs a kiosk call and turns a thrown error (lost connection, server restart) into a
 * "failed" reply, so an unattended tablet goes back to the keypad instead of an error page.
 */
export async function orFailed<T>(
  call: () => Promise<T>,
): Promise<T | { ok: false; error: "failed" }> {
  try {
    return await call();
  } catch (error) {
    tellStuck(error); // the tablet is always open: after a release it must load the page again
    return { ok: false, error: "failed" };
  }
}
