import type { CompanyLink } from "./links";

export type MoneyNotice =
  | "signInBank"
  | "signInBills"
  | "signInBoth"
  | "bankPermission"
  | "bankUnreadable"
  | "billsPermission"
  | "billsUnreadable";

/** What keeps the balances and the bills away. Signing in comes first: until then nothing else of it can be put right. */
export function moneyNotices(l: CompanyLink): MoneyNotice[] {
  const lacks = new Set(l.sign_in_for);
  const notices: MoneyNotice[] = [];
  if (lacks.size > 1) notices.push("signInBoth");
  else if (lacks.has("bank")) notices.push("signInBank");
  else if (lacks.has("bills")) notices.push("signInBills");
  if (l.reads_bank && l.bank_problem && !lacks.has("bank"))
    notices.push(l.bank_problem === "permission" ? "bankPermission" : "bankUnreadable");
  if (l.bills_in === "provider" && l.bills_problem && !lacks.has("bills"))
    notices.push(l.bills_problem === "permission" ? "billsPermission" : "billsUnreadable");
  return notices;
}

/** Typed bank accounts that could be one in the accounting software, and those that were read there (public.fin_link_accounts). */
export type AccountsToSort = {
  company: string;
  accounts: { id: string; name: string; gone: boolean }[];
  there: { id: string; name: string }[];
};

/** A company whose bills are kept in its accounting software (public.fin_bills_kept). */
export type KeptBills = { company: string; name: string; from: string };
