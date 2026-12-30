import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { formatPence } from "@/core/money";
import { Alert } from "@/components/ui/feedback";
import { getCurrentProperty } from "@/core/properties";
import { can, type Workspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { addDays, londonToday } from "@/core/time";

/**
 * This week's labour cost at the current property: the rota's estimate against
 * clocked time so far (hourly pay only). Pay access after two-step sign-in.
 */
export async function WeeklyCost({ ws }: { ws: Workspace }) {
  if (
    !ws.enabledModules.has("rota") ||
    !ws.enabledModules.has("hr_pay") ||
    !can(ws, "pay.manage") ||
    !twoStepOk(ws)
  )
    return null;
  const { current } = await getCurrentProperty(ws);
  if (!current) return null;
  const today = londonToday();
  const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  const sunday = addDays(monday, 6);
  const supabase = await createClient();
  const args = { p_org: ws.organisation.id, p_location: current.id, p_from: monday, p_to: sunday };
  const clocking = ws.enabledModules.has("time_attendance");
  const [rota, actual] = await Promise.all([
    supabase.rpc("labour_cost", args),
    clocking ? supabase.rpc("labour_cost_actual", args) : null,
  ]);
  const t = await getTranslations("app.dashboard.weeklyCost");
  // A failed read is said, never shown as £0.
  if (rota.error || actual?.error) {
    const tl = await getTranslations("departmentLimits");
    return <Alert tone="danger">{tl("loadFailed")}</Alert>;
  }
  const sum = (
    rows: { cost_pence: number; work_date: string }[] | null | undefined,
    upTo?: string,
  ) =>
    (rows ?? [])
      .filter((r) => !upTo || r.work_date <= upTo)
      .reduce((n, r) => n + Number(r.cost_pence), 0);
  const planned = sum(rota.data);
  const plannedSoFar = sum(rota.data, today);
  const clocked = sum(actual?.data);
  const training = (rota.data ?? []).reduce((n, r) => n + Number(r.training_pence), 0);
  const max = Math.max(1, planned, clocked);
  const bar = (n: number) => `${(n / max) * 100}%`;
  return (
    <Card>
      <CardHeader className="flex-row items-start gap-3">
        <div>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{current.name}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <dl className="flex flex-col gap-2">
          <div>
            <div className="flex justify-between">
              <dt>{t("planned")}</dt>
              <dd className="font-semibold tabular-nums">{formatPence(planned)}</dd>
            </div>
            <div className="bg-surface-muted mt-1 h-2 rounded-full">
              <div className="bg-primary h-full rounded-full" style={{ width: bar(planned) }} />
            </div>
          </div>
          {clocking ? (
            <div>
              <div className="flex justify-between">
                <dt>{t("clocked")}</dt>
                <dd className="font-semibold tabular-nums">{formatPence(clocked)}</dd>
              </div>
              <div className="bg-surface-muted mt-1 h-2 rounded-full">
                <div
                  className="bg-foreground h-full rounded-full"
                  style={{ width: bar(clocked) }}
                />
              </div>
              <p className="text-muted-foreground mt-1 text-xs">
                {t("soFar", { planned: formatPence(plannedSoFar) })}
              </p>
            </div>
          ) : null}
          {training ? (
            <div className="flex justify-between">
              <dt>{t("training")}</dt>
              <dd className="font-semibold tabular-nums">{formatPence(training)}</dd>
            </div>
          ) : null}
        </dl>
        <p className="text-muted-foreground text-xs">{t("hint")}</p>
        <Link
          href={`/app/${ws.organisation.slug}/rota?week=${monday}`}
          className="text-primary inline-flex min-h-11 items-center self-start text-xs font-semibold hover:underline"
        >
          {t("open")}
        </Link>
      </CardContent>
    </Card>
  );
}
