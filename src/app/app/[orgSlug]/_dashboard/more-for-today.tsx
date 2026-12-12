import { Suspense } from "react";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, ChevronRight, Circle, MessagesSquare } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, Skeleton } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { can, type Workspace } from "@/core/tenancy";
import { modulesSetupStep } from "@/core/setup-steps";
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
 * "More for today": the existing smaller cards, unchanged inside. Getting started, shift
 * handovers and allergen changes keep their switches in Settings → Dashboard. Most of these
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
        {widgets.has("getting_started") ? (
          <Suspense fallback={<CardSkeleton />}>
            <GettingStartedWidget workspace={ws} />
          </Suspense>
        ) : null}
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
            <WorkingToday ws={ws} />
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
  const [{ data: latest }, { count: openIssues }] = await Promise.all([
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
      : Promise.resolve({ count: 0 }),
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
        {!latest?.length ? (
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

async function GettingStartedWidget({ workspace }: { workspace: Workspace }) {
  const t = await getTranslations("app.dashboard");
  const supabase = await createClient();
  const orgId = workspace.organisation.id;
  const base = `/app/${workspace.organisation.slug}/settings`;
  const [{ count: locationCount }, { count: memberCount }, { count: inviteCount }] =
    await Promise.all([
      supabase
        .from("locations")
        .select("id", { count: "exact", head: true })
        .eq("organisation_id", orgId),
      supabase
        .from("memberships")
        .select("id", { count: "exact", head: true })
        .eq("organisation_id", orgId)
        .is("deleted_at", null),
      can(workspace, "people.manage")
        ? supabase
            .from("invitations")
            .select("id", { count: "exact", head: true })
            .eq("organisation_id", orgId)
        : Promise.resolve({ count: 0 }),
    ]);

  // Only module managers see the granted list; for anyone else, the switched-on modules stand in.
  const modulesStep = modulesSetupStep({
    granted: can(workspace, "modules.manage")
      ? workspace.grantedModules.size
      : workspace.enabledModules.size,
    enabled: workspace.enabledModules.size,
  });
  const steps = [
    { label: t("setupOrg"), done: true },
    {
      label: t("setupLocation"),
      done: (locationCount ?? 0) > 0,
      href: can(workspace, "locations.manage") ? `${base}/locations` : undefined,
    },
    {
      label: t("setupTeam"),
      done: (memberCount ?? 0) > 1 || (inviteCount ?? 0) > 0,
      href: can(workspace, "people.manage") ? `${base}/people` : undefined,
    },
    {
      label: t(modulesStep.label),
      done: modulesStep.done,
      href: can(workspace, "modules.manage") ? `${base}/modules` : undefined,
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("setupTitle")}</CardTitle>
        <CardDescription>{workspace.organisation.name}</CardDescription>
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
                </span>
                <span className="sr-only">{step.done ? t("stepDone") : t("stepToDo")}</span>
                {!step.done && step.href ? (
                  <ChevronRight className="text-muted-foreground ml-auto size-4" aria-hidden />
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
