import { getTranslations } from "next-intl/server";
import { headerLabels } from "@/components/app-shell/header-labels";
import type { DashCtx } from "./registry";
import { loadChecksToday, loadEventsToday, loadShiftsToday } from "./data";
import { todaysPlan, type PlanItem } from "./plan";
import { ComingUpList, type ComingUpRow } from "./coming-up-list";

const AREA = { check: "operations", event: "fnb", shifts: "people" } as const;

/**
 * The Overview hero's "Coming up today" glass panel (board APP1): Today's Plan items still to
 * come (the same request-cached loaders as the Today's Plan card, so no query is added).
 */
export async function ComingUpPanel({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  const base = `/app/${ws.organisation.slug}`;
  const [t, tp, labels, checks, events, shifts] = await Promise.all([
    getTranslations("app.dashboard.comingUp"),
    getTranslations("app.dashboard.plan"),
    headerLabels(),
    loadChecksToday(ws, scope),
    loadEventsToday(ws, scope, today),
    loadShiftsToday(ws, scope, today),
  ]);
  const { items } = todaysPlan({
    checks,
    events,
    shifts,
    today,
    base,
    showWhere: scope.locationIds.length > 1,
  });
  const title = (i: PlanItem) =>
    i.kind === "shifts"
      ? tp("shiftsStart", { count: i.count })
      : i.kind === "event"
        ? `${i.title} ${tp("eventGuests", { count: i.guests })}`
        : i.where
          ? `${i.title} (${i.where})`
          : i.title;
  const rows: ComingUpRow[] = items.map((i) => ({
    key: i.key,
    time: i.time,
    title: title(i),
    area: AREA[i.kind],
    areaLabel: labels.short[AREA[i.kind]],
    href: i.href,
    done: i.kind === "check" && i.done,
  }));
  const dueChecks = items.filter((i) => i.kind === "check");
  return (
    <ComingUpList
      rows={rows}
      checks={{ done: dueChecks.filter((i) => i.done).length, total: dueChecks.length }}
      seeMoreHref={`${base}/today`}
      labels={{
        kicker: t("kicker"),
        title: t("title"),
        label: t("label"),
        checksDone: t("checksDone"),
        checksOf: t.raw("checksOf") as string,
        empty: t("empty"),
        done: tp("done"),
      }}
    />
  );
}
