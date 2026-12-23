import { getTranslations } from "next-intl/server";
import {
  Ban,
  CalendarClock,
  ChefHat,
  ClipboardCheck,
  ClipboardList,
  FileCheck,
  Package,
  PartyPopper,
  Receipt,
  ShieldX,
  SprayCan,
  Thermometer,
  TriangleAlert,
  Truck,
  Users,
  Utensils,
  Wheat,
  type LucideIcon,
} from "lucide-react";
import Link from "@/components/ui/link";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { StatTile, StatTileRow } from "@/components/ui/stat-tile";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace } from "@/core/tenancy";
import { coversWholeProperty } from "@/modules/rota/scope";
import { formatClock, formatDate, formatLongDate, londonToday } from "@/core/time";
import type { CountSummary } from "@/core/today";
import { loadHub, type HubData } from "./load";
import type { HubAction, HubCard, HubKind, HubKpi } from "./plan";
import { HubRows } from "./rows";
import { FeatureCard } from "@/components/ui/feature-card";

/**
 * A Food & Beverage hub: one page for the restaurant, the kitchen or the bar that gathers
 * today's figures from pages that already exist and links to them. It records nothing itself.
 */
export async function HubPage({ orgSlug, kind }: { orgSlug: string; kind: HubKind }) {
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("app.hubs");
  const { current } = await getCurrentProperty(ws);
  const base = `/app/${ws.organisation.slug}`;
  const today = londonToday();
  const title = t(`${kind}.title`);

  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={title} description={t(`${kind}.description`)} />
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }

  const data = await loadHub(ws, kind, current.id, today);
  const { plan } = data;
  const settings = can(ws, "org.manage") ? `${base}/settings/integrations` : undefined;

  const actionHref: Record<HubAction, string> = {
    startChecks: `${base}/checklists`,
    startBarSetUp: `${base}/checklists`,
    logIssue: `${base}/issues/new`,
    handover: `${base}/handovers/new`,
    recordTemperature: `${base}/food-safety`,
    recordDelivery: kind === "bar" ? `${base}/stock/deliveries` : `${base}/food-safety/deliveries`,
    recordWaste: `${base}/stock/waste`,
    recordRefusal: `${base}/bar/refusals`,
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={title}
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        description={t(`${kind}.description`)}
        actions={
          plan.actions.length ? (
            <div className="flex flex-wrap gap-2.5">
              {plan.actions.map((a, i) => (
                <Button key={a} asChild variant={i === 0 ? "primary" : "ink"}>
                  <Link href={actionHref[a]}>{t(`actions.${a}`)}</Link>
                </Button>
              ))}
            </div>
          ) : undefined
        }
      />
      {data.failed ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}
      {plan.empty ? <Alert tone="info">{t("empty")}</Alert> : null}

      {plan.kpis.length ? (
        <Card>
          <h2 className="sr-only">{t("figures")}</h2>
          <StatTileRow>
            {plan.kpis.map((k) => (
              <Kpi key={k} k={k} data={data} t={t} settings={settings} />
            ))}
          </StatTileRow>
        </Card>
      ) : null}

      {plan.cards.length ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {plan.cards.map((c) => (
            <HubCardView
              key={c}
              c={c}
              kind={kind}
              data={data}
              t={t}
              base={base}
              today={today}
              everyone={coversWholeProperty(ws, current.id)}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

type T = Awaited<ReturnType<typeof getTranslations<"app.hubs">>>;

const ofTotal = (s: CountSummary | null) => (s ? `${s.done} / ${s.total}` : null);

function Kpi({ k, data, t, settings }: { k: HubKpi; data: HubData; t: T; settings?: string }) {
  const label = t(`kpis.${k}`);
  switch (k) {
    case "covers":
      return (
        <StatTile icon={Utensils} label={label} period={t("today")} value={data.covers ?? null} />
      );
    case "bookings":
    case "till":
      return (
        <StatTile
          icon={k === "till" ? Receipt : CalendarClock}
          label={label}
          value={null}
          unavailable="notConnected"
          unavailableHref={settings}
        />
      );
    case "team":
      return (
        <StatTile
          icon={Users}
          label={label}
          period={t("today")}
          value={data.team?.people ?? null}
          pill={
            data.team?.open
              ? { text: t("openShifts", { count: data.team.open }), tone: "warning" }
              : undefined
          }
        />
      );
    case "checks":
      return (
        <SummaryTile
          icon={ClipboardCheck}
          label={label}
          s={data.checks?.summary ?? null}
          problem={t("overdue", { count: data.checks?.summary.problem ?? 0 })}
          t={t}
        />
      );
    case "temperatures":
      return (
        <SummaryTile
          icon={Thermometer}
          label={label}
          s={data.temperatures}
          problem={t("outOfRange", { count: data.temperatures?.problem ?? 0 })}
          t={t}
        />
      );
    case "cleaning":
      return (
        <SummaryTile
          icon={SprayCan}
          label={label}
          s={data.cleaning}
          problem={t("missed", { count: data.cleaning?.problem ?? 0 })}
          t={t}
        />
      );
    case "issues":
      return (
        <StatTile
          icon={TriangleAlert}
          label={label}
          period={t("now")}
          value={data.issues?.length ?? null}
          tone={data.issues?.length ? "warning" : "accent"}
        />
      );
    case "deliveries":
      return (
        <StatTile
          icon={Truck}
          label={label}
          period={t("today")}
          value={data.deliveries?.length ?? null}
        />
      );
    case "stock":
      return (
        <StatTile
          icon={Package}
          label={label}
          period={t("now")}
          value={data.stock?.length ?? null}
          tone={data.stock?.length ? "warning" : "accent"}
        />
      );
    case "prep":
      return (
        <StatTile
          icon={ClipboardList}
          label={label}
          period={t("today")}
          value={data.prep ? `${data.prep.done} / ${data.prep.done + data.prep.open}` : null}
          tone={data.prep?.open ? "warning" : "accent"}
        />
      );
    case "eightySix":
      return (
        <StatTile
          icon={Ban}
          label={label}
          period={t("now")}
          value={data.eightySix?.length ?? null}
          tone={data.eightySix?.length ? "warning" : "accent"}
        />
      );
    case "refusals":
      return (
        <StatTile
          icon={ShieldX}
          label={data.refusalsOwn ? t("kpis.refusalsOwn") : label}
          period={t("today")}
          value={data.refusals}
        />
      );
  }
}

function SummaryTile({
  icon,
  label,
  s,
  problem,
  t,
}: {
  icon: LucideIcon;
  label: string;
  s: CountSummary | null;
  problem: string;
  t: T;
}) {
  return (
    <StatTile
      icon={icon}
      label={label}
      period={t("today")}
      value={ofTotal(s)}
      pill={s?.problem ? { text: problem, tone: "danger" } : undefined}
    />
  );
}

function Shell({
  icon: Icon,
  title,
  description,
  href,
  linkLabel,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  href: string;
  linkLabel: string;
  children: React.ReactNode;
}) {
  return (
    <FeatureCard strip={1} icon={<Icon />} title={title} className="h-full">
      {description ? <p className="text-muted-foreground -mt-1 text-sm">{description}</p> : null}
      <div className="flex flex-1 flex-col gap-3">{children}</div>
      <Link
        href={href}
        className="text-accent-text inline-flex min-h-11 items-center self-start text-sm font-semibold hover:underline"
      >
        {linkLabel}
      </Link>
    </FeatureCard>
  );
}

function Count({ s, t }: { s: CountSummary | null; t: T }) {
  if (!s) return <p className="text-muted-foreground text-sm">{t("noData")}</p>;
  if (!s.total) return <p className="text-muted-foreground text-sm">{t("noneDue")}</p>;
  return (
    <p className="text-sm">
      <span className="text-2xl font-semibold">{s.done}</span> / {s.total} {t("done")}
    </p>
  );
}

function HubCardView({
  c,
  kind,
  data,
  t,
  base,
  today,
  everyone,
}: {
  c: HubCard;
  kind: HubKind;
  data: HubData;
  t: T;
  base: string;
  today: string;
  /** They see every department's shifts at this property. */
  everyone: boolean;
}) {
  const card = (k: string) => ({ title: t(`cards.${k}.title`), linkLabel: t(`cards.${k}.link`) });
  switch (c) {
    case "checks":
      return (
        <Shell
          icon={ClipboardCheck}
          {...card(kind === "bar" ? "barChecks" : "checks")}
          href={`${base}/checklists`}
        >
          <HubRows
            empty={t("noneDue")}
            items={(data.checks?.rows ?? []).map((r) => ({
              id: r.id,
              main: r.name,
              side: (
                <Badge tone={r.done ? "success" : r.overdue ? "danger" : "neutral"}>
                  {t(r.done ? "status.done" : r.overdue ? "status.overdue" : "status.toDo")}
                </Badge>
              ),
            }))}
          />
        </Shell>
      );
    case "allergens":
      return (
        <Shell
          icon={Wheat}
          {...card(kind === "bar" ? "drinksAllergens" : "allergens")}
          href={`${base}/allergens/chart`}
        >
          <p className="text-sm">
            {t(`cards.${kind === "bar" ? "drinksAllergens" : "allergens"}.body`)}
          </p>
          <Alert tone="warning">{t("allergenDisclaimer")}</Alert>
        </Shell>
      );
    case "issues":
      return (
        <Shell icon={TriangleAlert} {...card("issues")} href={`${base}/issues`}>
          <HubRows
            empty={t("cards.issues.empty")}
            items={(data.issues ?? []).map((i) => ({
              id: i.id,
              main: i.title,
              side: (
                <Badge
                  tone={i.severity === "high" || i.severity === "critical" ? "danger" : "warning"}
                >
                  {formatDate(i.reported_at) === formatDate(today)
                    ? formatClock(i.reported_at)
                    : formatDate(i.reported_at)}
                </Badge>
              ),
            }))}
          />
        </Shell>
      );
    case "team":
      return (
        <Shell
          icon={Users}
          {...card("team")}
          description={t(everyone ? "cards.team.description" : "cards.team.descriptionOwn")}
          href={`${base}/rota`}
        >
          {data.team ? (
            <p className="text-sm">
              {t("cards.team.body", { people: data.team.people, shifts: data.team.shifts })}
              {data.team.open ? ` ${t("openShifts", { count: data.team.open })}` : ""}
            </p>
          ) : (
            <p className="text-muted-foreground text-sm">{t("noData")}</p>
          )}
        </Shell>
      );
    case "events":
      return (
        <Shell
          icon={PartyPopper}
          {...card(kind === "bar" ? "eventsTonight" : "events")}
          href={`${base}/events`}
        >
          <HubRows
            empty={t("cards.events.empty")}
            items={(data.events ?? []).map((e) => ({
              id: e.id,
              main: `${formatClock(e.starts_at)} · ${e.title}`,
              side: t("guests", { count: e.guests }),
            }))}
          />
        </Shell>
      );
    case "temperatures":
      return (
        <Shell icon={Thermometer} {...card("temperatures")} href={`${base}/food-safety`}>
          <Count s={data.temperatures} t={t} />
          {data.temperatures?.problem ? (
            <Badge tone="danger" className="self-start">
              {t("outOfRange", { count: data.temperatures.problem })}
            </Badge>
          ) : null}
          {data.temperaturesElsewhere ? (
            <p className="text-muted-foreground text-sm">
              {t("cards.temperatures.elsewhere", { count: data.temperaturesElsewhere })}
            </p>
          ) : null}
        </Shell>
      );
    case "cleaning":
      return (
        <Shell icon={SprayCan} {...card("cleaning")} href={`${base}/food-safety/cleaning`}>
          <Count s={data.cleaning} t={t} />
          {data.cleaning?.problem ? (
            <Badge tone="danger" className="self-start">
              {t("missed", { count: data.cleaning.problem })}
            </Badge>
          ) : null}
        </Shell>
      );
    case "deliveries":
      return (
        <Shell
          icon={Truck}
          {...card("deliveries")}
          href={kind === "bar" ? `${base}/stock/deliveries` : `${base}/food-safety/deliveries`}
        >
          <HubRows
            empty={t("cards.deliveries.empty")}
            items={(data.deliveries ?? []).map((d) => ({
              id: d.id,
              main: d.label,
              side: d.problem ? (
                <Badge tone="danger">{t("cards.deliveries.problem")}</Badge>
              ) : (
                formatClock(d.at)
              ),
            }))}
          />
        </Shell>
      );
    case "recipes":
      return (
        <Shell icon={ChefHat} {...card("recipes")} href={`${base}/allergens/dishes`}>
          {data.recipes ? (
            <p className="text-sm">
              {t("cards.recipes.body", {
                approved: data.recipes.approved,
                total: data.recipes.total,
                waiting: data.recipes.total - data.recipes.approved,
              })}
            </p>
          ) : (
            <p className="text-muted-foreground text-sm">{t("noData")}</p>
          )}
          <p className="text-muted-foreground text-xs">{t("cards.recipes.note")}</p>
        </Shell>
      );
    case "stock":
      return (
        <Shell
          icon={Package}
          {...card(kind === "bar" ? "barStock" : "stock")}
          href={`${base}/stock`}
        >
          <HubRows
            empty={t("cards.stock.empty")}
            items={(data.stock ?? []).map((s) => ({
              id: s.id,
              main: s.name,
              side: (
                <Badge tone={s.on_hand <= 0 ? "danger" : "warning"}>
                  {t("onHand", { count: s.on_hand })}
                </Badge>
              ),
            }))}
          />
        </Shell>
      );
    case "haccp":
      return (
        <Shell icon={FileCheck} {...card("haccp")} href={`${base}/food-safety/haccp`}>
          <p className="text-sm">{t("cards.haccp.body")}</p>
          <Link
            href={`${base}/food-safety/records`}
            className="text-accent-text inline-flex min-h-11 items-center self-start text-sm font-semibold hover:underline"
          >
            {t("cards.haccp.records")}
          </Link>
          <p className="text-muted-foreground text-xs">{t("cards.haccp.note")}</p>
        </Shell>
      );
    case "prep":
      return (
        <Shell icon={ClipboardList} {...card("prep")} href={`${base}/kitchen/prep`}>
          {data.prep ? (
            <p className="text-sm">
              {t("cards.prep.body", {
                done: data.prep.done,
                needed: data.prep.done + data.prep.open,
              })}
            </p>
          ) : (
            <p className="text-muted-foreground text-sm">{t("cards.prep.empty")}</p>
          )}
        </Shell>
      );
    case "eightySix":
      return (
        <Shell icon={Ban} {...card("eightySix")} href={`${base}/eighty-six`}>
          <HubRows
            empty={t("cards.eightySix.empty")}
            items={(data.eightySix ?? []).map((e) => ({
              id: e.id,
              main: e.name,
              side: (
                <Badge tone="danger">
                  {t("cards.eightySix.since", { time: formatClock(e.marked_at) })}
                </Badge>
              ),
            }))}
          />
        </Shell>
      );
    case "refusals":
      return (
        <Shell icon={ShieldX} {...card("refusals")} href={`${base}/bar/refusals`}>
          <p className="text-sm">
            {data.refusals === null
              ? t("noData")
              : t(data.refusalsOwn ? "cards.refusals.bodyOwn" : "cards.refusals.body", {
                  count: data.refusals,
                })}
          </p>
          <p className="text-muted-foreground text-xs">{t("cards.refusals.note")}</p>
        </Shell>
      );
  }
}
