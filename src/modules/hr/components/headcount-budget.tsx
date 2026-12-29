import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { can, type Workspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import type { HeadcountOffer } from "../headcount";
import { budgetFromHeadcount } from "../plan-actions";

/**
 * On a budget: the headcount plan as its wages, for whoever may see pay and change that budget. Once used, it says
 * when, and whether the plan has changed since. The budget's own numbers never follow by themselves.
 */
export async function HeadcountBudget({ ws, id }: { ws: Workspace; id: string }) {
  if (!ws.enabledModules.has("hr_pay") || !can(ws, "pay.manage") || !can(ws, "finance.budget"))
    return null;
  const t = await getTranslations("hr.plan.budget");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_headcount_to_budget", {
    p_org: ws.organisation.id,
    p_budget: id,
  });
  // 42501: somebody asked for one department's part, or without that property.
  if (error?.code === "42501") return null;
  const o = error ? null : (data as unknown as HeadcountOffer);
  if (o && !o.on && (o.why === "no_plan" || o.why === "not_draft")) return null;
  return (
    <TintBox id="headcount" heading="h2" tone="peach" title={t("title")}>
      <BoxBody>
        {!o ? (
          <Alert tone="danger">{t("failed")}</Alert>
        ) : (
          <>
            {o.on ? (
              <p className="font-semibold">
                {t("from", { date: formatDate(o.on), name: o.by ?? "" })}{" "}
                {o.edited ? t("edited") : t(o.changed ? "changed" : "same")}
              </p>
            ) : null}
            {o.why ? (
              <p>{t(`why.${o.why}`, { names: (o.missing ?? []).join(", ") })}</p>
            ) : (
              <>
                <p className="max-w-3xl">
                  {t("body", { total: formatPence(o.total ?? 0) })}{" "}
                  {o.replaces ? t("replaces") : null}
                </p>
                {o.rise ? (
                  <Alert tone="warning" live={false}>
                    {t("rise")}
                  </Alert>
                ) : null}
                {o.rates_until ? (
                  <p className="text-muted-foreground text-sm">
                    {t("ratesUntil", { date: formatDate(o.rates_until) })}
                  </p>
                ) : null}
                <ActionForm action={budgetFromHeadcount}>
                  <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                  <input type="hidden" name="budget" value={id} />
                  <input type="hidden" name="seen" value={o.seen} />
                  <SubmitButton className="self-start max-md:w-full">{t("use")}</SubmitButton>
                </ActionForm>
              </>
            )}
            {can(ws, "hr.view") ? (
              <Link
                href={`/app/${ws.organisation.slug}/staff/hr-plan/headcount`}
                className="text-accent-text self-start font-semibold underline underline-offset-4"
              >
                {t("open")}
              </Link>
            ) : null}
          </>
        )}
      </BoxBody>
    </TintBox>
  );
}
