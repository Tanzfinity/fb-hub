import "server-only";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { MfaRequired } from "@/components/mfa/mfa-required";
import type { PermissionKey } from "@/core/permissions";
import { can, requireModule, requirePermission, type Workspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { mayOpenCash } from "./cash-access";
import { loadSetup } from "./data";

/**
 * The same three checks on every Finance page: module, permission, then two-step sign-in. Returns the page to
 * show instead until this session has passed it, else null. A layout alone is not enough: Next.js does not run it again
 * when someone moves between its pages. The database checks all three too.
 */
export async function financeGate(
  ws: Workspace,
  permission: PermissionKey,
  page: { title: string; next: string },
) {
  requireModule(ws, "finance");
  requirePermission(ws, "finance.view");
  requirePermission(ws, permission);
  return twoStep(ws, page);
}

/** Budgets: also for people who only fill in a part or approve. The database decides which budgets they read. */
export const canOpenBudgets = (ws: Workspace) =>
  can(ws, "finance.view") || can(ws, "finance.budget") || can(ws, "finance.approve_budget");
export function requireBudgets(ws: Workspace) {
  if (!canOpenBudgets(ws)) requirePermission(ws, "finance.view");
}
export async function budgetGate(ws: Workspace, page: { title: string; next: string }) {
  requireModule(ws, "finance");
  requireBudgets(ws);
  return twoStep(ws, page);
}

/** CAPEX: also for people who only ask for big purchases or approve them. The database decides which ones they read. */
export const canOpenCapex = (ws: Workspace) =>
  can(ws, "finance.view") || can(ws, "finance.capex") || can(ws, "finance.approve_capex");
export async function capexGate(ws: Workspace, page: { title: string; next: string }) {
  requireModule(ws, "finance");
  if (!canOpenCapex(ws)) requirePermission(ws, "finance.view");
  return twoStep(ws, page);
}
/** Bills: also for people who only approve them. They see those that wait, and nothing else of Finance. */
export const canApproveBills = (ws: Workspace) => can(ws, "finance.approve_bills");
export async function billsGate(ws: Workspace, page: { title: string; next: string }) {
  requireModule(ws, "finance");
  if (!canApproveBills(ws)) requirePermission(ws, "finance.view");
  return twoStep(ws, page);
}

/**
 * The cash flow: finance.cash, the whole business and access to pay, because the wages are in it. Somebody without one of
 * them goes to the bills, which is the other half of the same menu entry.
 */
export async function cashGate(ws: Workspace, page: { title: string; next: string }) {
  const gate = await financeGate(ws, "finance.view", page);
  if (gate) return gate;
  if (!mayOpenCash(ws, await loadSetup(ws))) redirect(`/app/${ws.organisation.slug}/finance/costs`);
  return null;
}

/** Counting a till needs no more than this one: its page shows no sales. */
export const canCount = (ws: Workspace) => can(ws, "finance.count_till");

/** Sending a photo of a bill too: its page shows no amounts, and only what the person sent. */
export const canSendBill = (ws: Workspace) => can(ws, "finance.send_bill");

/** Some page of Finance, for its layout. */
export function requireSomeFinance(ws: Workspace) {
  if (
    !canOpenBudgets(ws) &&
    !canOpenCapex(ws) &&
    !canCount(ws) &&
    !canSendBill(ws) &&
    !canApproveBills(ws)
  )
    requirePermission(ws, "finance.view");
}

async function twoStep(ws: Workspace, page: { title: string; next: string }) {
  if (twoStepOk(ws)) return null;
  const t = await getTranslations("finance.twoStep");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={page.title} />
      <FinanceTabs ws={ws} />
      <MfaRequired
        next={page.next}
        title={t("title")}
        hints={{ verify: t("verify"), setup: t("setup") }}
      />
    </div>
  );
}
