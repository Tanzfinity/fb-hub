import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Circle,
  ClipboardCheck,
  GraduationCap,
  ListChecks,
  MessagesSquare,
  ShieldAlert,
  Sparkles,
  SprayCan,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, type Workspace } from "@/core/tenancy";
import { isWidgetKey, WIDGETS, type WidgetKey } from "@/core/widgets";
import { timeZone } from "@/i18n/request";

const WIDGET_ICONS: Record<WidgetKey, LucideIcon> = {
  action_centre: ListChecks,
  getting_started: Sparkles,
  departments: Building2,
  todays_checks: ClipboardCheck,
  cleaning: SprayCan,
  handovers: MessagesSquare,
  allergen_changes: ShieldAlert,
  training_due: GraduationCap,
  maintenance: Wrench,
  events: CalendarDays,
  audits: ClipboardCheck,
  location_comparison: BarChart3,
};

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

  const widgets = workspace.organisation.dashboard_widgets.filter(isWidgetKey);
  if (!widgets.includes("action_centre")) widgets.unshift("action_centre");

  const firstName = (workspace.user.fullName ?? "").split(" ")[0] || workspace.user.email || "";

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
        {widgets.map((key) => (
          <Widget key={key} widget={key} workspace={workspace} />
        ))}
      </div>
    </div>
  );
}

async function Widget({ widget, workspace }: { widget: WidgetKey; workspace: Workspace }) {
  switch (widget) {
    case "action_centre":
      return <ActionCentreWidget />;
    case "getting_started":
      return <GettingStartedWidget workspace={workspace} />;
    case "departments":
      return <DepartmentsWidget workspace={workspace} />;
    default:
      return <ModuleWidget widget={widget} workspace={workspace} />;
  }
}

async function ActionCentreWidget() {
  const t = await getTranslations("app.dashboard");
  return (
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
  );
}

async function GettingStartedWidget({ workspace }: { workspace: Workspace }) {
  const t = await getTranslations("app.dashboard");
  const tc = await getTranslations("common");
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
        .eq("organisation_id", orgId),
      can(workspace, "people.manage")
        ? supabase
            .from("invitations")
            .select("id", { count: "exact", head: true })
            .eq("organisation_id", orgId)
        : Promise.resolve({ count: 0 }),
    ]);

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
      label: t("setupModules"),
      done: workspace.enabledModules.size > 0,
      href: can(workspace, "modules.manage") ? `${base}/modules` : undefined,
      soon: true,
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
                {!step.done && step.soon ? (
                  <Badge className="ml-auto">{tc("comingSoon")}</Badge>
                ) : !step.done && step.href ? (
                  <ChevronRight className="text-muted-foreground ml-auto size-4" aria-hidden />
                ) : null}
              </>
            );
            return (
              <li key={step.label}>
                {!step.done && step.href ? (
                  <Link
                    href={step.href}
                    className="hover:bg-background -mx-2 flex items-center gap-3 rounded-md px-2 py-2 text-sm"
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

async function DepartmentsWidget({ workspace }: { workspace: Workspace }) {
  const t = await getTranslations("app.dashboard");
  const tw = await getTranslations("widgets");
  const tk = await getTranslations("departmentKinds");
  const supabase = await createClient();
  const orgId = workspace.organisation.id;
  const [{ data: locations }, { data: departments }] = await Promise.all([
    supabase
      .from("locations")
      .select("id, name")
      .eq("organisation_id", orgId)
      .is("archived_at", null)
      .order("name"),
    supabase
      .from("departments")
      .select("id, name, kind, location_id")
      .eq("organisation_id", orgId)
      .is("archived_at", null)
      .order("name"),
  ]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{tw("departments")}</CardTitle>
      </CardHeader>
      <CardContent>
        {(departments ?? []).length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noDepartments")}</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {(locations ?? []).map((loc) => {
              const items = (departments ?? []).filter((d) => d.location_id === loc.id);
              if (items.length === 0) return null;
              return (
                <li key={loc.id} className="flex flex-col gap-2">
                  <p className="text-sm font-semibold">{loc.name}</p>
                  <div className="flex flex-wrap gap-2">
                    {items.map((d) => (
                      <Badge key={d.id} tone="info" title={tk(d.kind as never)}>
                        {d.name}
                      </Badge>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

async function ModuleWidget({ widget, workspace }: { widget: WidgetKey; workspace: Workspace }) {
  const t = await getTranslations("app.dashboard");
  const tw = await getTranslations("widgets");
  const tmod = await getTranslations("moduleNames");
  const tc = await getTranslations("common");
  const moduleKey = WIDGETS[widget].module;
  const Icon = WIDGET_ICONS[widget];
  const enabled = moduleKey ? workspace.enabledModules.has(moduleKey) : true;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="bg-primary/10 flex size-10 items-center justify-center rounded-full">
            <Icon className="text-primary size-5" aria-hidden />
          </span>
          <CardTitle>{tw(widget)}</CardTitle>
        </div>
        {!enabled ? <Badge>{tc("comingSoon")}</Badge> : null}
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground text-sm">
          {enabled
            ? t("widgetEmpty")
            : t("widgetArrives", { module: moduleKey ? tmod(moduleKey) : "" })}
        </p>
      </CardContent>
    </Card>
  );
}
