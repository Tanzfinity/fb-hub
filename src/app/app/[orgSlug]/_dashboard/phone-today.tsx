import { getTranslations } from "next-intl/server";
import {
  ChevronRight,
  CircleAlert,
  Clock,
  Inbox,
  Megaphone,
  Plus,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import Link from "@/components/ui/link";
import { Alert, Badge } from "@/components/ui/feedback";
import { getActionItems } from "@/components/action-centre/action-list";
import { can } from "@/core/tenancy";
import { nowMs } from "@/core/time";
import type { DashCtx } from "./registry";
import { loadApprovals, loadChecksToday, loadForecasts, loadShiftsToday } from "./data";
import { actionSummary, coversByDay, shiftCounts } from "./shape";
import { checksDone, topNeeds } from "./phone-today-shape";

/** How many items "Needs you now" shows on the phone; the rest are one tap away. */
const NEEDS_MAX = 3;

const linkClass =
  "text-accent-text inline-flex min-h-11 items-center gap-1 text-sm font-semibold hover:underline";
const panel = "bg-surface border-border shadow-card rounded-2xl border";

/**
 * The manager phone Today screen below 768 px (board MP1, owner approved 18/12/2026): three
 * figures, the few things that need the manager now, the approvals waiting and three quick
 * buttons. It reuses the Overview's request-cached loaders and the Action Centre, so it adds no
 * query of its own; every part shows only when its gate is open. Desktop is unchanged.
 */
export async function ManagerPhoneToday({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  const [t, ta] = await Promise.all([
    getTranslations("app.dashboard.phoneToday"),
    getTranslations("actionCentre"),
  ]);
  const base = `/app/${ws.organisation.slug}`;
  const [shifts, checks, forecasts, approvals, items] = await Promise.all([
    loadShiftsToday(ws, scope, today),
    loadChecksToday(ws, scope),
    loadForecasts(ws, scope, today),
    loadApprovals(ws),
    getActionItems(ws),
  ]);
  const now = nowMs();

  const figures: { key: string; href: string; value: string; label: string }[] = [];
  if (shifts.error !== "hidden") {
    const c = shifts.data
      ? shiftCounts(shifts.data.shifts, shifts.data.entries, shifts.data.now, shifts.data.timeOn, {
          onLeave: shifts.data.onLeave,
          openBreaks: shifts.data.openBreaks,
        })
      : null;
    figures.push({
      key: "onShift",
      href: `${base}/rota/today`,
      value: c ? String(c.onShiftNow) : "—",
      label: t("onShiftNow"),
    });
  }
  if (checks.error !== "hidden") {
    const c = checks.data ? checksDone(checks.data) : null;
    figures.push({
      key: "checks",
      href: `${base}/checklists`,
      value: c ? `${c.done}/${c.total}` : "—",
      label: t("checksDone"),
    });
  }
  if (forecasts.error !== "hidden") {
    const covers = forecasts.data ? coversByDay(forecasts.data, [today])[0].covers : null;
    figures.push({
      key: "covers",
      href: `${base}/rota/planning`,
      value: covers === null ? "—" : String(covers),
      label: t("coversToday"),
    });
  }

  const summary = items ? actionSummary(items, scope.locationIds, now) : null;
  const needs = summary ? topNeeds(summary.open, now, NEEDS_MAX) : [];

  const has = (m: Parameters<typeof ws.enabledModules.has>[0]) => ws.enabledModules.has(m);
  const quick: { href: string; icon: LucideIcon; label: string }[] = [];
  if (has("briefings") && can(ws, "briefings.publish"))
    quick.push({ href: `${base}/briefings/new`, icon: Megaphone, label: t("postBriefing") });
  if (has("rota") && can(ws, "rota.manage"))
    quick.push({ href: `${base}/rota`, icon: Plus, label: t("addShift") });
  if (has("incidents") && can(ws, "incidents.report"))
    quick.push({ href: `${base}/issues/new`, icon: TriangleAlert, label: t("reportIssue") });

  return (
    <div data-manager-phone-today className="flex flex-col gap-5">
      {figures.length ? (
        <ul aria-label={t("figuresLabel")} className="grid grid-cols-3 gap-2.5">
          {figures.map((f) => (
            <li key={f.key} className="min-w-0">
              <Link
                href={f.href}
                className={`${panel} hover:bg-surface-muted flex h-full min-h-20 flex-col items-center justify-center gap-0.5 px-1.5 py-3 text-center`}
              >
                <span className="text-2xl font-extrabold tracking-[-0.02em] tabular-nums">
                  {f.value}
                </span>
                <span className="text-muted-foreground text-xs leading-tight font-semibold">
                  {f.label}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      <section aria-labelledby="phone-needs" className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-3">
          <h2 id="phone-needs" className="text-lg font-extrabold">
            {t("needsTitle")}
          </h2>
          <Link
            href={`${base}/actions${scope.mode === "all" ? "?scope=all" : ""}`}
            className={linkClass}
          >
            {t("seeAll")}
            <ChevronRight className="size-4" aria-hidden />
          </Link>
        </div>
        {!summary ? (
          <Alert tone="warning">{ta("loadFailed")}</Alert>
        ) : needs.length === 0 ? (
          <p className={`${panel} text-muted-foreground px-4 py-4 text-sm`}>{t("needsNone")}</p>
        ) : (
          <ul className={`${panel} divide-border flex flex-col divide-y overflow-hidden`}>
            {needs.map((i) => {
              const overdue = i.due_at !== null && Date.parse(i.due_at) < now;
              const Icon = i.severity === 1 ? TriangleAlert : overdue ? Clock : CircleAlert;
              return (
                <li key={`${i.kind}-${i.ref_id}`}>
                  <Link
                    href={`${base}${i.link}`}
                    className="hover:bg-surface-muted flex min-h-16 items-center gap-3 px-4 py-2.5"
                  >
                    <Icon
                      className={
                        i.severity === 1
                          ? "text-danger size-5 shrink-0"
                          : "text-accent-text size-5 shrink-0"
                      }
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{i.title}</span>
                      <span className="text-muted-foreground block truncate text-xs">
                        {ta(`kinds.${i.kind}` as never)}
                      </span>
                    </span>
                    {i.severity === 1 ? (
                      <Badge tone="danger">{ta("severity.1")}</Badge>
                    ) : overdue ? (
                      <Badge tone="warning">{t("overdue")}</Badge>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {summary && summary.open.length > needs.length ? (
          <p className="text-muted-foreground text-xs">
            {t("needsMore", { count: summary.open.length - needs.length })}
          </p>
        ) : null}
      </section>

      {approvals.error !== "hidden" ? (
        <Link
          href={`${base}/approvals`}
          className={`${panel} hover:bg-surface-muted flex min-h-16 items-center gap-3 px-4 py-2.5`}
        >
          <Inbox className="text-accent-text size-5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">
              {approvals.data === null
                ? t("approvalsTitle")
                : t("approvalsWaiting", { count: approvals.data })}
            </span>
            <span className="text-muted-foreground block text-xs">{t("approvalsHint")}</span>
          </span>
          <ChevronRight className="text-muted-foreground size-5 shrink-0" aria-hidden />
        </Link>
      ) : null}

      {quick.length ? (
        <nav aria-label={t("quickTitle")} className="grid grid-cols-3 gap-2.5">
          {quick.map((b) => (
            <Link
              key={b.href}
              href={b.href}
              className={`${panel} hover:bg-surface-muted flex min-h-20 flex-col items-center justify-center gap-1.5 p-2 text-center text-xs font-semibold`}
            >
              <b.icon className="text-accent-text size-6" aria-hidden />
              {b.label}
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
