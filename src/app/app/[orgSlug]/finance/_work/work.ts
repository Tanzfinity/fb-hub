import { addDays } from "@/core/time";

/** What the finance team has to do, worked out from what each part of the app already says. Pure. */

type Invoice = { state: string; due_on: string | null; balance_pence: number };
export function eventMoney(list: Invoice[], today: string) {
  const end = addDays(today, 30);
  const sum = (some: Invoice[]) => ({
    count: some.length,
    pence: some.reduce((n, i) => n + i.balance_pence, 0),
  });
  const owed = list.filter((i) => i.state === "due_soon" || i.state === "not_due");
  const soon = (i: Invoice) => i.due_on !== null && i.due_on < end;
  return {
    late: sum(list.filter((i) => i.state === "overdue")),
    soon: sum(owed.filter(soon)),
    later: sum(owed.filter((i) => !soon(i))),
  };
}

/** More would make the page slow, and the first is the next to do. */
const MOST = 3;
/** Ended months in which a place is still open: the first of them, and how many come later. */
export function monthsToClose(months: { month: string; status: string }[], now: string) {
  const open = [
    ...new Set(months.filter((m) => m.month < now && m.status !== "locked").map((m) => m.month)),
  ].sort();
  return { first: open.slice(0, MOST), more: Math.max(0, open.length - MOST) };
}
