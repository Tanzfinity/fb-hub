import { getTranslations } from "next-intl/server";
import { CheckCircle2, Circle, ListChecks } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { getWorkspace } from "@/core/tenancy";
import { timeZone } from "@/i18n/request";

function dayPeriod(date: Date): "morning" | "afternoon" | "evening" {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone }).format(date),
  );
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

export default async function DashboardPage({ params }: PageProps<"/app/[orgSlug]">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  const t = await getTranslations("app.dashboard");
  const tc = await getTranslations("common");

  const supabase = await createClient();
  const [{ count: locationCount }, { count: memberCount }] = await Promise.all([
    supabase
      .from("locations")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", workspace.organisation.id),
    supabase
      .from("memberships")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", workspace.organisation.id),
  ]);

  const firstName = (workspace.user.fullName ?? "").split(" ")[0] || workspace.user.email || "";
  const steps = [
    { label: t("setupOrg"), done: true },
    { label: t("setupLocation"), done: (locationCount ?? 0) > 0 },
    { label: t("setupTeam"), done: (memberCount ?? 0) > 1, soon: true },
    { label: t("setupModules"), done: workspace.enabledModules.size > 0, soon: true },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <p className="eyebrow">{workspace.organisation.name}</p>
        <h1 className="text-4xl">
          <span className="font-light">
            {t("greetingLead", { period: t(`periods.${dayPeriod(new Date())}`) })}
          </span>{" "}
          <span className="font-extrabold">{firstName}</span>
        </h1>
        <p className="text-muted-foreground max-w-2xl">{t("intro")}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t("actionCentreTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={ListChecks}
              title={t("actionCentreEmpty")}
              body={t("actionCentreEmptyHint")}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("setupTitle")}</CardTitle>
            <CardDescription>{workspace.organisation.name}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-3">
              {steps.map((step) => (
                <li key={step.label} className="flex items-center gap-3 text-sm">
                  {step.done ? (
                    <CheckCircle2 className="text-success size-5 shrink-0" aria-hidden />
                  ) : (
                    <Circle className="text-muted-foreground size-5 shrink-0" aria-hidden />
                  )}
                  <span className={step.done ? "text-muted-foreground line-through" : undefined}>
                    {step.label}
                  </span>
                  <span className="sr-only">{step.done ? t("stepDone") : t("stepToDo")}</span>
                  {!step.done && step.soon ? (
                    <Badge className="ml-auto">{tc("comingSoon")}</Badge>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
