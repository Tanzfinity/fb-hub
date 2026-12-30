import { DemoNote } from "@/components/app-shell/demo-note";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { requireSomeFinance } from "@/modules/finance/open";

/**
 * Finance is closed to people without `finance.view` (Budgets and CAPEX also open for those who draft, ask or approve) and to businesses that have not switched it on. Each page checks
 * again, with two-step sign-in (`financeGate`), because a layout is not run again between its own pages.
 */
export default async function FinanceLayout({
  children,
  params,
}: LayoutProps<"/app/[orgSlug]/finance">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "finance");
  requireSomeFinance(ws);
  return (
    <>
      <DemoNote slug={orgSlug} />
      {children}
    </>
  );
}
