import { contractEndInput, londonToday } from "@/core/time";

/** Whole days after today that a demo is still open: 0 on its last day (UK days, whatever the clocks do). */
export function demoDaysLeft(endsAt: string, now = new Date()): number {
  const day = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
  return Math.max(0, day(contractEndInput(endsAt)) - day(londonToday(now)));
}
