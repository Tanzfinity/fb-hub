import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";

/**
 * Finance is closed to people without `finance.view` and to businesses that have not switched it on. Each page checks
 * again, with two-step sign-in (`financeGate`), because a layout is not run again between its own pages.
 */
export default async function FinanceLayout({
  children,
  params,
}: LayoutProps<"/app/[orgSlug]/finance">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "finance");
  requirePermission(ws, "finance.view");
  return children;
}
