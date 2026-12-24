import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { loadMenus } from "@/components/app-shell/workspace-menus";
import { Skeleton } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { TintBox, type BoxTone } from "@/components/ui/tint-box";
import { workCount } from "@/core/my-work";
import { listTeam } from "@/core/people";
import { isoToLondonLocal, nowMs } from "@/core/time";
import { cn } from "@/lib/utils";
import { loadChecksToday, loadEventsToday, loadShiftsToday } from "../_dashboard/data";
import { gates } from "../_dashboard/gates";
import { loadOpenItems } from "../_dashboard/open-items";
import { todaysPlan, type PlanItem } from "../_dashboard/plan";
import type { DashCtx } from "../_dashboard/registry";
import { shiftCounts } from "../_dashboard/shape";
import type { TodayCard } from "./cards";
import { jobsByArea } from "./jobs-by-area";
import { FOOT, LoadFailed } from "./needs-you";
import { onShiftLines } from "./on-shift";

/** Rows in Plan and On shift, as in the picture. With more, the last row becomes "See all". */
const ROWS = 5;
const rowsFor = (total: number) => (total > ROWS ? ROWS - 1 : ROWS);
const ROW = "border-border flex min-h-[42px] items-center gap-3 border-t px-5";
const TONE: Record<TodayCard, BoxTone> = {
  today_plan: "mauve",
  on_shift: "cream",
  jobs_by_area: "peach",
};

export const TODAY_BOXES: {
  key: TodayCard;
  visible: (ctx: DashCtx) => boolean;
  Card: (p: { ctx: DashCtx }) => React.ReactNode;
}[] = [
  {
    key: "today_plan",
    visible: ({ ws }) => gates.checksToday(ws) || gates.events(ws) || gates.shifts(ws),
    Card: PlanBox,
  },
  { key: "on_shift", visible: ({ ws }) => gates.shifts(ws), Card: OnShiftBox },
  { key: "jobs_by_area", visible: () => true, Card: JobsBox },
];

/** The box's name with quiet rows, the height it is likely to have. */
export async function TodayBoxWaiting({ card }: { card: TodayCard }) {
  const t = await getTranslations("workspaceCustomise.dashboardCards");
  return (
    <TintBox title={t(card)} tone={TONE[card]} className="flex-1" headClassName={headOf(card)}>
      {Array.from({ length: ROWS }, (_, i) => (
        <div key={i} aria-hidden className={ROW}>
          <Skeleton className="h-4 w-full max-w-60" />
        </div>
      ))}
    </TintBox>
  );
}

/** On a phone Plan is a plain list under "Today", as in the phone picture. */
const headOf = (card: TodayCard) => (card === "today_plan" ? "max-md:sr-only" : undefined);

/** First names for the plan, whole names for who is on shift. */
async function names(ctx: DashCtx): Promise<Map<string, string>> {
  return new Map((await listTeam(ctx.ws)).map((m) => [m.membershipId, m.name]));
}

async function PlanBox({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  const base = `/app/${ws.organisation.slug}`;
  const [t, tf, tw, checks, events, shifts, who] = await Promise.all([
    getTranslations("app.home.today"),
    getTranslations("app.home.figures"),
    getTranslations("work"),
    loadChecksToday(ws, scope),
    loadEventsToday(ws, scope, today),
    loadShiftsToday(ws, scope, today),
    names(ctx),
  ]);
  const { items, failed } = todaysPlan({
    checks,
    events,
    shifts,
    today,
    base,
    showWhere: scope.locationIds.length > 1,
  });
  // From what comes next; late in the day the latest earlier ones fill the box.
  const clock = isoToLondonLocal(new Date(nowMs()).toISOString()).slice(11, 16);
  const rows = rowsFor(items.length);
  const ahead = items.findIndex((i) => i.time >= clock);
  const from = Math.min(ahead < 0 ? items.length : ahead, Math.max(0, items.length - rows));
  const words = (i: PlanItem) => {
    if (i.kind === "check") return i.where ? `${i.title}, ${i.where}` : i.title;
    if (i.kind === "event") return t("guests", { title: i.title, count: i.guests });
    const first = i.people.map((id) => who.get(id)?.split(" ")[0]).filter((n) => n !== undefined);
    const n = i.count - 2;
    if (first.length === i.count && i.count === 1) return t("startOne", { a: first[0] });
    if (first.length === i.count && i.count === 2)
      return t("startTwo", { a: first[0], b: first[1] });
    if (first.length >= 2 && n > 0) return t("startMany", { a: first[0], b: first[1], n });
    return t("startOpen", { count: i.count });
  };
  return (
    <TintBox
      data-today="today_plan"
      title={t("plan")}
      tone={TONE.today_plan}
      className="flex-1"
      headClassName={headOf("today_plan")}
    >
      {failed ? <LoadFailed words={t("planFailed")} retry={tf("retry")} href={base} /> : null}
      {items.length === 0 && !failed ? (
        <p className={cn(ROW, "text-muted-foreground max-md:border-t-0")}>{t("planEmpty")}</p>
      ) : (
        <ul>
          {items.slice(from, from + rows).map((i) => (
            <li key={i.key} className="border-border border-t max-md:first:border-t-0">
              <Link href={i.href} className="hover:bg-surface-muted flex min-h-[41px] gap-3 px-5">
                <b className="text-accent-text w-12 shrink-0 self-center tabular-nums">{i.time}</b>
                <span className="min-w-0 flex-1 self-center py-1.5 leading-[1.35]">
                  {words(i)}
                  {i.kind === "check" && i.done ? (
                    <span className="text-muted-foreground">, {t("done")}</span>
                  ) : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {items.length > rows ? (
        <Link href={`${base}/today`} className={FOOT}>
          {tw("seeAll", { count: items.length })}
          <span className="sr-only">, {t("plan")}</span>
        </Link>
      ) : null}
    </TintBox>
  );
}

async function OnShiftBox({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  const base = `/app/${ws.organisation.slug}`;
  const [t, tf, tw, shifts, who] = await Promise.all([
    getTranslations("app.home.today"),
    getTranslations("app.home.figures"),
    getTranslations("work"),
    loadShiftsToday(ws, scope, today),
    names(ctx),
  ]);
  const box = { title: t("onShift"), tone: TONE.on_shift, className: "flex-1" } as const;
  if (!shifts.data)
    return (
      <TintBox {...box} data-today="on_shift">
        <LoadFailed words={t("onShiftFailed")} retry={tf("retry")} href={base} />
      </TintBox>
    );
  const d = shifts.data;
  const c = shiftCounts(d.shifts, d.entries, d.now, d.timeOn, d);
  const { now, finished } = onShiftLines(d);
  const total = now.length + finished.length;
  const rows = rowsFor(total);
  const here = now.slice(0, rows);
  const gone = finished.slice(0, rows - here.length);
  const row = (l: (typeof now)[number], quiet: boolean) => (
    <li key={l.id} className={cn(ROW, "justify-between py-1.5")}>
      <span className="min-w-0">
        <span className="font-semibold">{who.get(l.membershipId) ?? t("someone")}</span>{" "}
        {l.role ? <span className="text-muted-foreground text-sm">{l.role}</span> : null}
      </span>
      <span className={cn("whitespace-nowrap tabular-nums", quiet && "text-muted-foreground")}>
        {l.times}
      </span>
    </li>
  );
  return (
    <TintBox
      {...box}
      data-today="on_shift"
      count={tf("of", { part: c.onShiftNow, whole: c.onRotaToday })}
    >
      {here.length ? (
        <ul>{here.map((l) => row(l, false))}</ul>
      ) : (
        <p className={cn(ROW, "text-muted-foreground")}>{t("onShiftEmpty")}</p>
      )}
      {gone.length ? (
        <>
          <h4 className="border-border bg-background text-muted-foreground border-t px-5 pt-[9px] pb-[7px] text-sm leading-[1.45] font-semibold">
            {t("finished")}
          </h4>
          <ul>{gone.map((l) => row(l, true))}</ul>
        </>
      ) : null}
      {total > rows ? (
        <Link href={`${base}/rota/today`} className={FOOT}>
          {tw("seeAll", { count: total })}
          <span className="sr-only">, {t("onShift")}</span>
        </Link>
      ) : null}
    </TintBox>
  );
}

/** Everything open, by header menu. The same items as Needs you, so the totals always agree. */
async function JobsBox({ ctx }: { ctx: DashCtx }) {
  const base = `/app/${ctx.ws.organisation.slug}`;
  const [t, tn, tf, items, menus] = await Promise.all([
    getTranslations("app.home.today"),
    getTranslations("app.home.needs"),
    getTranslations("app.home.figures"),
    loadOpenItems(ctx.ws),
    loadMenus(ctx.ws),
  ]);
  const box = { title: t("jobs"), tone: TONE.jobs_by_area, className: "flex-1" } as const;
  if (!items)
    return (
      <TintBox {...box} data-today="jobs_by_area">
        <LoadFailed words={tn("failed")} retry={tf("retry")} href={base} />
      </TintBox>
    );
  const now = nowMs();
  const label = new Map(menus.menus.map((m) => [m.key as string, m.label]));
  const rows = jobsByArea(
    items,
    menus.menus.map((m) => m.key),
    now,
  );
  return (
    <TintBox {...box} data-today="jobs_by_area" count={workCount(items, now)}>
      <ul>
        {rows.map((r) => (
          <li
            key={r.menu}
            className="border-border flex min-h-9 items-center justify-between gap-3 border-t px-5"
          >
            <span className="min-w-0">{label.get(r.menu) ?? t("other")}</span>
            {r.count ? (
              <span className="font-bold whitespace-nowrap">
                {t("jobsToDo", { count: r.count })}
              </span>
            ) : (
              <span className="text-muted-foreground whitespace-nowrap">{t("allClear")}</span>
            )}
          </li>
        ))}
      </ul>
    </TintBox>
  );
}

/** One standard Today box behind a placeholder of its own shape. */
export function TodayBox({ card, ctx }: { card: TodayCard; ctx: DashCtx }) {
  const { Card } = TODAY_BOXES.find((b) => b.key === card)!;
  return (
    <Suspense fallback={<TodayBoxWaiting card={card} />}>
      <Card ctx={ctx} />
    </Suspense>
  );
}
