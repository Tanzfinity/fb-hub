/**
 * Standard UK bank holidays worked out from the usual rules (fixed dates, Easter,
 * first/last Mondays, and the next weekday when a date falls at a weekend).
 * One-off changes announced by the government (for example a coronation or a moved
 * May holiday) are not included: managers add or remove those days themselves,
 * and the screen asks them to check GOV.UK.
 */
export type BankHolidayRegion = "england_wales" | "scotland" | "northern_ireland";
export const BANK_HOLIDAY_REGIONS: BankHolidayRegion[] = [
  "england_wales",
  "scotland",
  "northern_ireland",
];

export type BankHolidayKey =
  | "newYear"
  | "newYear2"
  | "stPatrick"
  | "goodFriday"
  | "easterMonday"
  | "earlyMay"
  | "spring"
  | "boyne"
  | "summer"
  | "stAndrew"
  | "christmas"
  | "boxing";

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const iso = (d: Date) => d.toISOString().slice(0, 10);
const plus = (d: Date, days: number) => new Date(d.getTime() + days * 864e5);
const weekend = (d: Date) => d.getUTCDay() === 0 || d.getUTCDay() === 6;

/** Easter Sunday (Gregorian calendar, anonymous algorithm). */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(year, month, day);
}

function firstMonday(year: number, month: number) {
  const d = utc(year, month, 1);
  return plus(d, (8 - d.getUTCDay()) % 7);
}
function lastMonday(year: number, month: number) {
  const d = utc(year, month + 1, 0);
  return plus(d, -((d.getUTCDay() + 6) % 7));
}

/** The standard bank holidays for a year and region, as ISO dates, in date order. */
export function standardBankHolidays(
  year: number,
  region: BankHolidayRegion,
): { date: string; key: BankHolidayKey }[] {
  const easter = easterSunday(year);
  // Fixed-date holidays move to the next free weekday when they fall at a weekend.
  const fixed: [BankHolidayKey, Date][] = [["newYear", utc(year, 1, 1)]];
  if (region === "scotland") fixed.push(["newYear2", utc(year, 1, 2)]);
  if (region === "northern_ireland") fixed.push(["stPatrick", utc(year, 3, 17)]);
  if (region === "northern_ireland") fixed.push(["boyne", utc(year, 7, 12)]);
  if (region === "scotland") fixed.push(["stAndrew", utc(year, 11, 30)]);
  fixed.push(["christmas", utc(year, 12, 25)], ["boxing", utc(year, 12, 26)]);

  const moving: [BankHolidayKey, Date][] = [
    ["goodFriday", plus(easter, -2)],
    ["earlyMay", firstMonday(year, 5)],
    ["spring", lastMonday(year, 5)],
    ["summer", region === "scotland" ? firstMonday(year, 8) : lastMonday(year, 8)],
  ];
  if (region !== "scotland") moving.push(["easterMonday", plus(easter, 1)]);

  const taken = new Set(moving.map(([, d]) => iso(d)));
  const out: { date: string; key: BankHolidayKey }[] = moving.map(([key, d]) => ({
    date: iso(d),
    key,
  }));
  // Weekday dates are fixed first, so a substitute never lands on another holiday.
  for (const [, d] of fixed) if (!weekend(d)) taken.add(iso(d));
  for (const [key, d] of fixed) {
    let day = d;
    if (weekend(day)) {
      while (weekend(day) || taken.has(iso(day))) day = plus(day, 1);
      taken.add(iso(day));
    }
    out.push({ date: iso(day), key });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
