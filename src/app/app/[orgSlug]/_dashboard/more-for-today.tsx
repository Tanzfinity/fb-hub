import { Suspense } from "react";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, ChevronRight, Circle, MessagesSquare } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, Skeleton } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { LoadProblem } from "@/components/load-problem";
import { can, type Workspace } from "@/core/tenancy";
import { modulesSetupStep, setupSteps } from "@/core/setup-steps";
import { getCurrentProperty } from "@/core/properties";
import { formatDateTime } from "@/core/time";
import { isWidgetKey } from "@/core/widgets";
import { DepartmentsToday } from "@/components/overview/departments-today";
import { BirthdaysCard } from "@/components/overview/birthdays";
import { WorkingToday } from "@/modules/rota/components/working-today";
import { WeeklyCost } from "@/modules/hr/components/weekly-cost";
import { ClockFeed } from "@/modules/time/components/clock-feed";
import { AllergenChangesWidget } from "@/modules/allergens/components/allergen-widget";
import type { DashCtx } from "./registry";

function CardSkeleton() {
  return <Skeleton className="h-64 rounded-lg" />;
}

/**
 * "More for today": the existing smaller cards, unchanged inside. Shift handovers and allergen
 * changes keep their switches in Settings → Dashboard. Most of these
 * cards read the current property only, so under "All properties" the section names it.
 */
export async function MoreForToday({ ctx }: { ctx: DashCtx }) {
  const { ws, scope } = ctx;
  const t = await getTranslations("app.dashboard.more");
  const widgets = new Set(ws.organisation.dashboard_widgets.filter(isWidgetKey));
  const m = ws.enabledModules;
  return (
    <section aria-labelledby="more-for-today" className="flex flex-col gap-4">
      <div className="flex flex-col gap-0.5">
        <h2 id="more-for-today" className="text-lg font-bold">
          {t("title")}
        </h2>
        {/* These cards show one property: say which while the overview covers all of them. */}
        {scope.mode === "all" && scope.current ? (
          <p className="text-muted-foreground text-sm">
            {t("atProperty", { property: scope.current.name })}
          </p>
        ) : null}
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
        {widgets.has("handovers") && m.has("handovers") ? (
          <Suspense fallback={<CardSkeleton />}>
            <HandoversWidget workspace={ws} />
          </Suspense>
        ) : null}
        {widgets.has("allergen_changes") && m.has("allergens") ? (
          <Suspense fallback={<CardSkeleton />}>
            <AllergenChangesWidget workspace={ws} />
          </Suspense>
        ) : null}
        {/* Each card streams in on its own, so one slow query does not hold up the page. */}
        <Suspense fallback={<CardSkeleton />}>
          <DepartmentsToday ws={ws} />
        </Suspense>
        {m.has("rota") && can(ws, "rota.view") ? (
          <Suspense fallback={<CardSkeleton />}>
            <WorkingToday ws={ws} within={scope.locationIds} />
          </Suspense>
        ) : null}
        <Suspense fallback={null}>
          <WeeklyCost ws={ws} />
        </Suspense>
        <Suspense fallback={null}>
          <ClockFeed ws={ws} />
        </Suspense>
        <Suspense fallback={null}>
          <BirthdaysCard ws={ws} />
        </Suspense>
      </div>
    </section>
  );
}

async function HandoversWidget({ workspace }: { workspace: Workspace }) {
  const t = await getTranslations("app.dashboard");
  const tw = await getTranslations("widgets");
  const supabase = await createClient();
  const { current } = await getCurrentProperty(workspace);
  const [{ data: latest, error }, { count: openIssues, error: issuesError }] = await Promise.all([
    supabase
      .from("handovers")
      .select("id, shift_label, submitted_at, acknowledged_at")
      .eq("organisation_id", workspace.organisation.id)
      .in("location_id", current ? [current.id] : [])
      .order("submitted_at", { ascending: false })
      .limit(3),
    // Open issues at this property, counted through their handover.
    current
      ? supabase
          .from("handover_items")
          .select("id, handovers!inner(location_id)", { count: "exact", head: true })
          .eq("organisation_id", workspace.organisation.id)
          .eq("status", "open")
          .eq("handovers.location_id", current.id)
      : Promise.resolve({ count: 0, error: null }),
  ]);
  const base = `/app/${workspace.organisation.slug}/handovers`;
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="bg-neutral-tint text-foreground flex size-10 items-center justify-center rounded-full">
            <MessagesSquare className="text-primary size-5" aria-hidden />
          </span>
          <CardTitle>{tw("handovers")}</CardTitle>
        </div>
        {openIssues ? <Badge tone="warning">{t("openIssues", { count: openIssues })}</Badge> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {error || issuesError ? <LoadProblem part="handovers" /> : null}
        {error ? null : !latest?.length ? (
          <p className="text-muted-foreground text-sm">{t("noHandovers")}</p>
        ) : (
          latest.map((h) => (
            <Link
              key={h.id}
              href={`${base}/${h.id}`}
              className="hover:bg-surface-muted -mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm"
            >
              <span className="truncate">
                {h.shift_label} · {formatDateTime(h.submitted_at)}
              </span>
              <Badge tone={h.acknowledged_at ? "success" : "warning"}>
                {h.acknowledged_at ? t("acknowledged") : t("awaiting")}
              </Badge>
            </Link>
          ))
        )}
        <Link
          href={base}
          className="text-primary inline-flex min-h-11 items-center self-start text-sm font-semibold hover:underline"
        >
          {t("openHandovers")}
        </Link>
      </CardContent>
    </Card>
  );
}

/**
 * "Getting started", at the top of Home until every step is done (design 2026-12-23, section 5),
 * unless the business switched it off. A failed read says so: done steps never show as to do.
 */
export async function GettingStarted({ workspace }: { workspace: Workspace }) {
  if (!workspace.organisation.dashboard_widgets.includes("getting_started")) return null;
  const t = await getTranslations("app.dashboard");
  const supabase = await createClient();
  const orgSlug = workspace.organisation.slug;
  // One call for every step (Phase A5). RLS applies, so each flag only reflects what this
  // person can see.
  const { data: progress, error } = await supabase.rpc("setup_progress", {
    p_org: workspace.organisation.id,
  });
  if (error) return <LoadProblem part="part" />;

  // Only module managers see the granted list; for anyone else, the switched-on modules stand in.
  const modulesStep = modulesSetupStep({
    granted: can(workspace, "modules.manage")
      ? workspace.grantedModules.size
      : workspace.enabledModules.size,
    enabled: workspace.enabledModules.size,
  });
  const labels: Record<string, string> = {
    org: t("setupOrg"),
    locations: t("setupLocation"),
    team: t("setupTeam"),
    setupPlan: t("setupPlan"),
    setupModules: t("setupModules"),
  };
  const steps = setupSteps({
    progress:
      progress && typeof progress === "object" && !Array.isArray(progress)
        ? (progress as Record<string, boolean>)
        : null,
    enabled: workspace.enabledModules,
    can: (permission) => can(workspace, permission),
    modules: modulesStep,
  }).map((s) => ({
    label: labels[s.key] ?? t(`setupFirst.${s.key}`),
    done: s.done,
    href: s.path ? `/app/${orgSlug}/${s.path}` : undefined,
    note: s.note ? t(`setupNote.${s.note}`) : undefined,
  }));
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("setupTitle")}</CardTitle>
        <CardDescription>
          {t("setupCount", { done: doneCount, total: steps.length })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-1">
          {steps.map((step) => {
            const inner = (
              <>
                {step.done ? (
                  <CheckCircle2 className="text-success size-5 shrink-0" aria-hidden />
                ) : (
                  <Circle className="text-muted-foreground size-5 shrink-0" aria-hidden />
                )}
                <span className={step.done ? "text-muted-foreground line-through" : "font-medium"}>
                  {step.label}
                  {step.note ? (
                    <span className="text-muted-foreground block font-normal">{step.note}</span>
                  ) : null}
                </span>
                <span className="sr-only">{step.done ? t("stepDone") : t("stepToDo")}</span>
                {!step.done && step.href ? (
                  <ChevronRight
                    className="text-muted-foreground ml-auto size-4 shrink-0"
                    aria-hidden
                  />
                ) : null}
              </>
            );
            return (
              <li key={step.label}>
                {!step.done && step.href ? (
                  <Link
                    href={step.href}
                    className="hover:bg-surface-muted -mx-2 flex items-center gap-3 rounded-md px-2 py-2 text-sm"
                  >
                    {inner}
                  </Link>
                ) : (
                  <div className="flex items-center gap-3 py-2 text-sm">{inner}</div>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
