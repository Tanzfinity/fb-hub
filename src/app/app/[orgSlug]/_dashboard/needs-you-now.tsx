import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { actionDetail } from "@/components/action-centre/action-list";
import {
  ACTION_AREAS,
  areaOf,
  countByArea,
  type ActionArea,
  type ActionItem,
} from "@/core/action-centre";
import { formatClock, isoToLondonLocal, nowMs } from "@/core/time";
import type { DashCtx } from "./registry";
import { actionSummary } from "./shape";
import { gates } from "./gates";
import { Checking, loadOpenItems, PendingRows, WaitForItems } from "./open-items";
import { NeedsYouNowList, type NeedsLabels, type NeedsRow } from "./needs-you-now-list";

/** "06/12 16:56" (London): short enough for the Due column. */
function shortDateTime(iso: string): string {
  const local = isoToLondonLocal(iso);
  return `${local.slice(8, 10)}/${local.slice(5, 7)} ${local.slice(11, 16)}`;
}

/** At most this many rows of each list go to the browser; the counts use the full list. */
const MAX_ROWS = 200;

const TONE = { 1: "danger", 2: "warning", 3: "accent" } as const;

/** "Needs you now": the Action Centre for the properties in scope, open and snoozed. */
export async function NeedsYouNowCard({ ctx }: { ctx: DashCtx }) {
  return (
    <WaitForItems ctx={ctx} fallback={<PendingNeeds />}>
      <NeedsYouNow ctx={ctx} />
    </WaitForItems>
  );
}

/** The title, the wait in words and eight rows, at the height of a full list from 768 px. */
async function PendingNeeds() {
  const t = await getTranslations("app.dashboard.needs");
  return (
    <Card data-needs-pending className="md:min-h-[890px]">
      <CardContent className="flex flex-col pt-5">
        <h2 className="pb-3 text-base leading-6 font-bold">{t("title")}</h2>
        <p className="text-muted-foreground pb-3 text-sm">
          <Checking />
        </p>
        <PendingRows rows={8} className="h-[66px]" />
      </CardContent>
    </Card>
  );
}

async function NeedsYouNow({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  const t = await getTranslations("app.dashboard.needs");
  const ta = await getTranslations("actionCentre");
  const items = await loadOpenItems(ws);
  const now = nowMs();
  const base = `/app/${ws.organisation.slug}`;

  if (!items) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <Alert tone="warning" live={false}>
            {ta("loadFailed")}
          </Alert>
        </CardContent>
      </Card>
    );
  }

  const summary = actionSummary(items, scope.locationIds, now);
  const names = new Map(scope.properties.map((p) => [p.id, p.name]));
  const rowOf = (i: ActionItem): NeedsRow => {
    const severity = ([1, 2, 3].includes(i.severity) ? i.severity : 3) as 1 | 2 | 3;
    const area = areaOf(i.kind);
    const dueToday = i.due_at ? isoToLondonLocal(i.due_at).slice(0, 10) === today : false;
    const detail = actionDetail(i, ta);
    return {
      id: `${i.kind}-${i.ref_id}`,
      href: `${base}${i.link}`,
      icon: i.kind,
      tone: TONE[severity],
      title: i.title,
      subtitle: [ta(`kinds.${i.kind}` as never), detail].filter(Boolean).join(" · "),
      property: i.location_id ? (names.get(i.location_id) ?? "") : t("everyProperty"),
      area,
      areaLabel: ta(`areas.${area}`),
      due: i.due_at,
      dueLabel: i.due_at ? (dueToday ? formatClock(i.due_at) : shortDateTime(i.due_at)) : "",
      overdue: !!i.due_at && Date.parse(i.due_at) < now,
      owner: i.owner_name ?? t("unassigned"),
      severity,
      severityLabel: ta(`severity.${severity}`),
    };
  };
  const open = summary.open.slice(0, MAX_ROWS).map(rowOf);
  const snoozed = summary.snoozed.slice(0, MAX_ROWS).map(rowOf);
  const snoozedByArea = { food_safety: 0, rota: 0, work: 0, people: 0 } as Record<
    ActionArea,
    number
  >;
  for (const i of summary.snoozed) snoozedByArea[areaOf(i.kind)] += 1;

  const labels: NeedsLabels = {
    title: t("title"),
    status: t("status"),
    open: t("open"),
    snoozed: t("snoozed"),
    areas: t("areas"),
    all: t("all"),
    areaNames: Object.fromEntries(ACTION_AREAS.map((a) => [a, ta(`areas.${a}`)])) as Record<
      ActionArea,
      string
    >,
    search: t("search"),
    sort: t("sort"),
    mostUrgent: t("mostUrgent"),
    dueSoonest: t("dueSoonest"),
    newTask: t("newTask"),
    item: t("item"),
    property: t("property"),
    area: t("area"),
    due: t("due"),
    owner: t("owner"),
    priority: t("priority"),
    action: t("action"),
    openItem: Object.fromEntries(
      [...open, ...snoozed].map((r) => [r.id, t("openItem", { title: r.title })]),
    ),
    overdue: t("overdue"),
    seeAll: t("seeAll"),
    empty: ta("empty"),
    emptyHint: ta("emptyHint"),
    snoozedEmpty: t("snoozedEmpty"),
    noMatch: t("noMatch"),
  };

  return (
    <Card>
      <CardContent className="pt-5">
        <NeedsYouNowList
          open={open}
          snoozed={snoozed}
          counts={{
            open: summary.open.length,
            snoozed: summary.snoozed.length,
            byArea: { open: countByArea(summary.open, now), snoozed: snoozedByArea },
          }}
          labels={labels}
          newTaskHref={gates.tasks(ws) ? `${base}/tasks` : null}
          seeAllHref={`${base}/actions${scope.mode === "all" ? "?scope=all" : ""}`}
        />
      </CardContent>
    </Card>
  );
}
