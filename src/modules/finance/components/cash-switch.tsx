import { getTranslations } from "next-intl/server";
import { can, type Workspace } from "@/core/tenancy";
import { mayOpenCash } from "../cash-access";
import type { FinanceSetup } from "../setup";
import { ViewSwitch } from "./dash/view-switch";

/** The pages under "Cash and bills". Somebody sees the ones that they may open. */
export async function CashSwitch({
  ws,
  setup,
  at,
}: {
  ws: Workspace;
  setup: Pick<FinanceSetup, "whole_business" | "sees_pay">;
  at: "close" | "bills" | "cash" | "held";
}) {
  const t = await getTranslations("finance.close.switch");
  const base = `/app/${ws.organisation.slug}/finance`;
  return (
    <ViewSwitch
      label={t("label")}
      views={[
        ...(can(ws, "finance.bills")
          ? [{ href: `${base}?view=work`, label: t("work"), active: false }]
          : []),
        { href: `${base}/daily-close`, label: t("close"), active: at === "close" },
        { href: `${base}/costs`, label: t("bills"), active: at === "bills" },
        ...(mayOpenCash(ws, setup)
          ? [{ href: `${base}/cash-flow`, label: t("cash"), active: at === "cash" }]
          : []),
        { href: `${base}/money-held`, label: t("held"), active: at === "held" },
      ]}
    />
  );
}
