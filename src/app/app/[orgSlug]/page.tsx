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
import { Badge } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, type Workspace } from "@/core/tenancy";
import { isWidgetKey, WIDGETS, type WidgetKey } from "@/core/widgets";
import { timeZone } from "@/i18n/request";
import { ActionList } from "@/components/action-centre/action-list";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { getCurrentProperty } from "@/core/properties";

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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 [&>*]:min-w-0">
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
      return <ActionCentreWidget workspace={workspace} />;
    case "todays_checks":
      return workspace.enabledModules.has("daily_operations") ? (
        <TodaysChecksWidget workspace={workspace} />
      ) : (
        <ModuleWidget widget={widget} workspace={workspace} />
      );
    case "handovers":
      return workspace.enabledModules.has("handovers") ? (
        <HandoversWidget workspace={workspace} />
      ) : (
        <ModuleWidget widget={widget} workspace={workspace} />
      );
    case "training_due":
      return workspace.enabledModules.has("training") ? (
        <TrainingWidget workspace={workspace} />
      ) : (
        <ModuleWidget widget={widget} workspace={workspace} />
      );
    case "getting_started":
      return <GettingStartedWidget workspace={workspace} />;
    case "departments":
      return <DepartmentsWidget workspace={workspace} />;
    default:
      return <ModuleWidget widget={widget} workspace={workspace} />;
  }
}

async function ActionCentreWidget({ workspace }: { workspace: Workspace }) {
  const t = await getTranslations("app.dashboard");
  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>{t("actionCentreTitle")}</CardTitle>
      </CardHeader>
      <CardContent>
        <ActionList ws={workspace} limit={6} />
      </CardContent>
    </Card>
  );
}

async function TodaysChecksWidget({ workspace }: { workspace: Workspace }) {
  const t = await getTranslations("app.dashboard");
  const tw = await getTranslations("widgets");
  const supabase = await createClient();
  const [{ data }, { current }] = await Promise.all([
    supabase.rpc("todays_checklists", { p_organisation_id: workspace.organisation.id }),
    getCurrentProperty(workspace),
  ]);
  const rows = (data ?? []).filter((r) => !current || r.location_id === current.id);
  const done = rows.filter((r) => r.run_status === "completed").length;
  const overdue = rows.filter((r) => r.is_overdue).length;
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="bg-primary/10 flex size-10 items-center justify-center rounded-full">
            <ClipboardCheck className="text-primary size-5" aria-hidden />
          </span>
          <CardTitle>{tw("todays_checks")}</CardTitle>
        </div>
        {overdue > 0 ? <Badge tone="danger">{t("overdueCount", { count: overdue })}</Badge> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noChecksToday")}</p>
        ) : (
          <>
            <p className="text-3xl font-extrabold tabular-nums">
              {done}
              <span className="text-muted-foreground text-lg font-light"> / {rows.length}</span>
            </p>
            <div className="bg-surface-muted h-2 overflow-hidden rounded-full">
              <div
                className="bg-primary h-full rounded-full"
                style={{ width: `${(done / rows.length) * 100}%` }}
              />
            </div>
          </>
        )}
        <Link
          href={`/app/${workspace.organisation.slug}/checklists`}
          className="text-primary text-sm font-semibold hover:underline"
        >
          {t("openChecklists")}
        </Link>
      </CardContent>
    </Card>
  );
}

async function TrainingWidget({ workspace }: { workspace: Workspace }) {
  const t = await getTranslations("app.dashboard");
  const tw = await getTranslations("widgets");
  const supabase = await createClient();
  const { data: mine } = await supabase
    .from("training_assignments")
    .select("id, course_id, due_on")
    .eq("organisation_id", workspace.organisation.id)
    .eq("user_id", workspace.user.id)
    .eq("status", "assigned")
    .order("due_on", { ascending: true, nullsFirst: false })
    .limit(3);
  const ids = (mine ?? []).map((a) => a.course_id);
  const { data: courses } = ids.length
    ? await supabase.from("courses").select("id, title").in("id", ids)
    : { data: [] as { id: string; title: string }[] };
  const title = new Map((courses ?? []).map((c) => [c.id, c.title]));
  const today = londonToday();
  const base = `/app/${workspace.organisation.slug}/training`;
  return (
    <Card>
      <CardHeader className="flex items-center gap-3">
        <span className="bg-primary/10 flex size-10 items-center justify-center rounded-full">
          <GraduationCap className="text-primary size-5" aria-hidden />
        </span>
        <CardTitle>{tw("training_due")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {!mine?.length ? (
          <p className="text-muted-foreground text-sm">{t("noTrainingDue")}</p>
        ) : (
          mine.map((a) => (
            <Link
              key={a.id}
              href={`${base}/assignments/${a.id}`}
              className="hover:bg-background -mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm"
            >
              <span className="truncate">{title.get(a.course_id)}</span>
              {a.due_on ? (
                <Badge tone={a.due_on < today ? "danger" : "info"}>{formatDate(a.due_on)}</Badge>
              ) : null}
            </Link>
          ))
        )}
        <Link href={base} className="text-primary text-sm font-semibold hover:underline">
          {t("openTraining")}
        </Link>
      </CardContent>
    </Card>
  );
}

async function HandoversWidget({ workspace }: { workspace: Workspace }) {
  const t = await getTranslations("app.dashboard");
  const tw = await getTranslations("widgets");
  const supabase = await createClient();
  const { current } = await getCurrentProperty(workspace);
  const { data: propertyHandovers } = await supabase
    .from("handovers")
    .select("id")
    .eq("organisation_id", workspace.organisation.id)
    .in("location_id", current ? [current.id] : [])
    .limit(1000);
  const ids = (propertyHandovers ?? []).map((h) => h.id);
  const [{ data: latest }, { count: openIssues }] = await Promise.all([
    supabase
      .from("handovers")
      .select("id, shift_label, submitted_at, acknowledged_at")
      .in("id", ids)
      .order("submitted_at", { ascending: false })
      .limit(3),
    supabase
      .from("handover_items")
      .select("id", { count: "exact", head: true })
      .in("handover_id", ids)
      .eq("status", "open"),
  ]);
  const base = `/app/${workspace.organisation.slug}/handovers`;
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="bg-primary/10 flex size-10 items-center justify-center rounded-full">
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
              className="hover:bg-background -mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm"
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
        <Link href={base} className="text-primary text-sm font-semibold hover:underline">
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
