import { can, type Workspace } from "@/core/tenancy";
import type { FinanceSetup } from "./setup";

/** The database asks the same: private.fin_cash_can(). */
export const mayOpenCash = (
  ws: Workspace,
  setup: Pick<FinanceSetup, "whole_business" | "sees_pay">,
) => can(ws, "finance.cash") && setup.whole_business && setup.sees_pay;
