import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { PoundSterling } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPence } from "@/core/money";
import { can, type Workspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";

/**
 * Estimated labour cost of the week's rota at a property (hourly pay only),
 * for people with pay access after two-step sign-in. Totals only.
 */
export async function LabourCost({
  ws,
  locationId,
  days,
  dayLabels,
  returnTo,
  budgetPence = null,
}: {
  ws: Workspace;
  locationId: string;
  days: string[];
  dayLabels: string[];
  returnTo: string;
  /** The week's labour cost budget, if one is set (for the variance). */
  budgetPence?: number | null;
}) {
  if (!ws.enabledModules.has("hr_pay") || !can(ws, "pay.manage")) return null;
  const t = await getTranslations("hr.labour");
  if (ws.user.aal !== "aal2") {
    return (
      <p className="text-muted-foreground text-sm">
        <PoundSterling className="mr-1 inline size-4" aria-hidden />
        {t("verifyFirst")}{" "}
        <Link
          href={`/verify?next=${encodeURIComponent(returnTo)}`}
          className="text-primary font-semibold hover:underline"
        >
          {t("verify")}
        </Link>
      </p>
    );
  }
  const supabase = await createClient();
  const { data } = await supabase.rpc("labour_cost", {
    p_org: ws.organisation.id,
    p_location: locationId,
    p_from: days[0],
    p_to: days[days.length - 1],
  });
  const byDay = new Map((data ?? []).map((r) => [r.work_date, r]));
  const total = (data ?? []).reduce((sum, r) => sum + Number(r.cost_pence), 0);
  const uncosted = (data ?? []).reduce((sum, r) => sum + r.uncosted_shifts, 0);
  // Training is paid at the normal rate but kept apart from the operational cost.
  const training = (data ?? []).reduce((sum, r) => sum + Number(r.training_pence), 0);
  const trainingMinutes = (data ?? []).reduce((sum, r) => sum + r.training_minutes, 0);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <PoundSterling className="text-accent-text size-5" aria-hidden />
          {t("title", { total: formatPence(total) })}
        </CardTitle>
        <CardDescription>
          {t("hint")}
          {uncosted ? ` ${t("uncosted", { count: uncosted })}` : ""}
        </CardDescription>
        {budgetPence !== null ? (
          <p
            className={
              total + training > budgetPence
                ? "text-warning text-sm font-semibold"
                : "text-sm font-medium"
            }
          >
            {t(total + training > budgetPence ? "overBudget" : "underBudget", {
              budget: formatPence(budgetPence),
              diff: formatPence(Math.abs(total + training - budgetPence)),
            })}
          </p>
        ) : null}
        {trainingMinutes ? (
          <p className="text-sm font-medium">
            {t("training", {
              cost: formatPence(training),
              hours: Math.round((trainingMinutes / 60) * 10) / 10,
            })}
          </p>
        ) : null}
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-7">
          {days.map((d, i) => (
            <div key={d} className="bg-surface-muted rounded-md p-2">
              <dt className="text-muted-foreground text-xs">{dayLabels[i]}</dt>
              <dd className="font-semibold">
                {formatPence(Number(byDay.get(d)?.cost_pence ?? 0))}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
