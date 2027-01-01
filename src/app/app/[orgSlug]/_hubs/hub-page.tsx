import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { PageHeader } from "@/components/app-shell/page-header";
import { ChangeHere } from "@/components/site/change-here";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRow } from "@/components/ui/list-row";
import { ListRows } from "./list-rows";
import { ShowMoreRows } from "@/components/ui/show-more";
import { TintBox, type BoxTone } from "@/components/ui/tint-box";
import { kitchenBoards } from "@/core/kitchen-boards";
import { listFormerPeople, listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace } from "@/core/tenancy";
import { formatClock, formatLongDate, londonToday, nowMs } from "@/core/time";
import { cn } from "@/lib/utils";
import { PrepTick, TickMark } from "@/modules/fnb/components/prep-tick";
import { memberName, type PREP_UNITS } from "@/modules/fnb/rules";
import { formatCelsius } from "@/modules/food-safety/format";
import { coversWholeProperty } from "@/modules/rota/scope";
import { FnbTabs } from "./fnb-tabs";
import { loadHub, type HubData } from "./load";
import { gates } from "../_dashboard/gates";
import { needRows, outSince } from "./needs";
import type { HubAction, HubCard, HubKind, HubKpi } from "./plan";

/** Rows in a box of the top row before "Show more". */
const ROWS = 6;

/**
 * A Food & Beverage hub: one page for the restaurant, the kitchen or the bar that gathers
 * today's figures from pages that already exist and links to them (the approved Kitchen picture:
 * three boxes, then one wide one). It records nothing itself but a ticked prep task.
 */
export async function HubPage({ orgSlug, kind }: { orgSlug: string; kind: HubKind }) {
  const ws = await getWorkspace(orgSlug);
  const [t, tl] = await Promise.all([
    getTranslations("app.hubs"),
    getTranslations("foodSafety.limits"),
  ]);
  const { current } = await getCurrentProperty(ws);
  const base = `/app/${ws.organisation.slug}`;
  const today = londonToday();
  const title = t(`${kind}.title`);
  const line = t("line", { date: formatLongDate(new Date(nowMs())) });

  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={title} description={line} />
        <FnbTabs ws={ws} page={`/${kind}`} />
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }

  const [data, boards, team, former] = await Promise.all([
    loadHub(ws, kind, current.id, today),
    kind === "kitchen" ? kitchenBoards(ws, current.id) : null,
    kind === "kitchen" ? listTeam(ws) : [],
    kind === "kitchen" ? listFormerPeople(ws) : [],
  ]);
  const { plan } = data;
  const has = (c: HubCard) => plan.cards.includes(c);
  const settings = can(ws, "org.manage") ? `${base}/settings/integrations` : undefined;

  const actionHref: Record<HubAction, string> = {
    startChecks: `${base}/checklists`,
    startBarSetUp: `${base}/checklists`,
    logIssue: `${base}/issues/new`,
    handover: `${base}/handovers/new`,
    recordTemperature: `${base}/food-safety`,
    recordDelivery: kind === "bar" ? `${base}/stock/deliveries` : `${base}/food-safety/deliveries`,
    recordWaste: `${base}/stock/waste`,
    recordRefusal: `${base}/bar/refusals?new=refusal`,
  };
  // The form on the prep list page, for those who may add to an open list there.
  const addPrep =
    data.prep?.openList && boards?.prep && can(ws, "fnb.prep_manage")
      ? `${base}/kitchen/prep?list=${data.prep.openList}&new=task`
      : null;
  const needs = needRows({
    data,
    kind,
    base,
    today,
    t: t as never,
    limits: {
      range: tl.raw("range") as string,
      below: tl.raw("below") as string,
      above: tl.raw("above") as string,
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={title}
        description={line}
        actions={
          plan.actions.length || addPrep ? (
            <>
              {plan.actions.map((a, i) => (
                <Button key={a} asChild variant={i === 0 && !addPrep ? "primary" : "secondary"}>
                  <Link href={actionHref[a]}>{t(`actions.${a}`)}</Link>
                </Button>
              ))}
              {addPrep ? (
                <Button asChild>
                  <Link href={addPrep}>{t("actions.addPrep")}</Link>
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      />
      <FnbTabs ws={ws} page={`/${kind}`} />
      {data.failed ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}
      {!plan.empty ? null : can(ws, "modules.manage") ? (
        <ChangeHere link={t("openModules")} href={`${base}/settings/modules`}>
          {t("emptyYou")}
        </ChangeHere>
      ) : (
        <Alert tone="info">{t("empty")}</Alert>
      )}

      {plan.cards.length ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <HubBox tone="peach" title={t("needs.title")} count={needs.length}>
            {needs.length ? (
              needs.map((n) => (
                <ListRow
                  key={n.id}
                  href={n.href}
                  title={n.title}
                  meta={n.meta}
                  fullTitle
                  trailing={
                    <span
                      className={cn(
                        "shrink-0 text-sm font-bold",
                        n.alert && "text-(--danger-text)",
                      )}
                    >
                      {n.word}
                    </span>
                  }
                />
              ))
            ) : (
              // A failed read is never shown as nothing to do.
              <EmptyState title={data.failed ? t("noData") : t("needs.empty")} />
            )}
          </HubBox>
          {kind === "restaurant" && has("checks") ? (
            <ChecksBox data={data} t={t} base={base} />
          ) : null}
          {has("temperatures") ? <FridgesBox data={data} t={t} base={base} /> : null}
          {kind === "bar" && has("stock") ? <StockBox data={data} t={t} base={base} /> : null}
          {has("eightySix") ? <OffMenuBox data={data} t={t} base={base} /> : null}
        </div>
      ) : null}

      {has("prep") ? (
        <PrepBox
          data={data}
          t={t}
          orgSlug={ws.organisation.slug}
          href={`${base}/kitchen/prep`}
          team={[...team, ...former]}
          mayTick={(task) => {
            if (task.closed || !boards) return false;
            const mine = can(ws, "fnb.prep")
              ? team.find((p) => p.userId === ws.user.id)?.membershipId
              : undefined;
            return boards.prep || Boolean(mine && task.assigned_to === mine);
          }}
        />
      ) : null}

      <Figures
        kind={kind}
        data={data}
        t={t}
        base={base}
        everyone={coversWholeProperty(ws, current.id)}
        dishes={can(ws, "allergens.manage") || can(ws, "allergens.approve")}
        records={gates.inspectionPack(ws)}
        settings={settings}
      />
    </div>
  );
}

type T = Awaited<ReturnType<typeof getTranslations<"app.hubs">>>;
type BoxProps = { data: HubData; t: T; base: string };

const ofTotal = (t: T, s: { done: number; total: number }) =>
  t("ofDone", { done: s.done, total: s.total });

/** A box of the top row: a tinted strip with its count, then rows. */
function HubBox({
  title,
  count,
  tone,
  description,
  children,
}: {
  title: string;
  count?: React.ReactNode;
  tone: BoxTone;
  description?: string;
  children: React.ReactNode;
}) {
  const rows = [children].flat().filter(Boolean) as React.ReactElement[];
  return (
    <TintBox heading="h2" title={title} count={count} tone={tone} description={description}>
      <ShowMoreRows
        as="ul"
        step={ROWS}
        aria-label={title}
        className="divide-border border-border divide-y overflow-hidden rounded-b-[13px] border-t"
      >
        {rows.map((row, i) => (
          <li key={row.key ?? i}>{row}</li>
        ))}
      </ShowMoreRows>
    </TintBox>
  );
}

/** A name on the left and one bold word or figure on the right. The whole row is the link. */
function ValueRow({
  href,
  name,
  value,
  alert = false,
}: {
  href: string;
  name: string;
  value: React.ReactNode;
  alert?: boolean;
}) {
  return (
    <Link
      href={href}
      className="hover:bg-surface-muted flex min-h-11 items-center justify-between gap-3 px-5 py-2 focus-visible:outline-offset-[-3px]"
    >
      <span className="min-w-0 break-words">{name}</span>
      <span className={cn("shrink-0 font-bold", alert && "text-(--danger-text)")}>{value}</span>
    </Link>
  );
}

function ChecksBox({ data, t, base }: BoxProps) {
  const rows = data.checks?.rows ?? [];
  return (
    <HubBox
      tone="mauve"
      title={t("cards.checks.title")}
      count={data.checks ? ofTotal(t, data.checks.summary) : undefined}
    >
      {rows.length ? (
        rows.map((r) => (
          <ValueRow
            key={r.id}
            href={`${base}/checklists`}
            name={r.name}
            value={t(r.done ? "status.done" : r.overdue ? "status.overdue" : "status.toDo")}
            alert={!r.done && r.overdue}
          />
        ))
      ) : (
        <EmptyState title={data.failed ? t("noData") : t("noneDue")} />
      )}
    </HubBox>
  );
}

function FridgesBox({ data, t, base }: BoxProps) {
  const s = data.temperatures;
  const cold = data.equipment.every((e) => ["fridge", "freezer", "display"].includes(e.kind));
  return (
    <HubBox
      tone="mauve"
      title={cold ? t("cards.temperatures.cold") : t("cards.temperatures.title")}
      count={s ? ofTotal(t, s) : undefined}
      description={
        [
          s?.problem ? t("outOfRangeToday", { count: s.problem }) : null,
          data.temperaturesElsewhere
            ? t("cards.temperatures.elsewhere", { count: data.temperaturesElsewhere })
            : null,
        ]
          .filter(Boolean)
          .join(" ") || undefined
      }
    >
      {data.equipment.length ? (
        data.equipment.map((e) => (
          <ValueRow
            key={e.id}
            href={`${base}/food-safety`}
            name={e.name}
            value={
              e.readings[0]
                ? formatCelsius(e.readings[0].reading_c)
                : data.failed
                  ? t("noData")
                  : t("cards.temperatures.none")
            }
            alert={outSince(e.readings) !== null}
          />
        ))
      ) : (
        <EmptyState title={data.failed ? t("noData") : t("noneDue")} />
      )}
    </HubBox>
  );
}

function StockBox({ data, t, base }: BoxProps) {
  const rows = data.stock ?? [];
  return (
    <HubBox tone="mauve" title={t("cards.barStock.title")} count={rows.length}>
      {rows.length ? (
        rows.map((s) => (
          <ValueRow
            key={s.id}
            href={`${base}/stock`}
            name={s.name}
            value={t("onHand", { count: s.on_hand })}
            alert={s.on_hand <= 0}
          />
        ))
      ) : (
        <EmptyState title={data.failed ? t("noData") : t("cards.barStock.empty")} />
      )}
    </HubBox>
  );
}

function OffMenuBox({ data, t, base }: BoxProps) {
  const rows = data.eightySix ?? [];
  return (
    <HubBox tone="cream" title={t("cards.eightySix.title")} count={rows.length}>
      {rows.length ? (
        rows.map((e) => (
          <ValueRow
            key={e.id}
            href={`${base}/eighty-six`}
            name={e.name}
            value={t("cards.eightySix.since", { time: formatClock(e.marked_at) })}
          />
        ))
      ) : (
        <EmptyState title={data.failed ? t("noData") : t("cards.eightySix.empty")} />
      )}
    </HubBox>
  );
}

type PrepTaskRow = NonNullable<HubData["prep"]>["tasks"][number];

/** Today's prep, as in the picture: a tick box, the task and how much, and who has it. */
async function PrepBox({
  data,
  t,
  orgSlug,
  href,
  team,
  mayTick,
}: {
  data: HubData;
  t: T;
  orgSlug: string;
  href: string;
  team: { membershipId: string; name: string }[];
  mayTick: (task: PrepTaskRow) => boolean;
}) {
  const tf = await getTranslations("fnb");
  const tasks = (data.prep?.tasks ?? []).filter((x) => x.status !== "not_needed");
  return (
    <ListRows
      tone="mauve"
      title={t("cards.prep.title")}
      count={
        data.prep
          ? ofTotal(t, { done: data.prep.done, total: data.prep.done + data.prep.open })
          : undefined
      }
    >
      {tasks.length ? (
        tasks.map((task) => {
          const done = task.status === "done";
          const who = memberName(team, task.assigned_to);
          return (
            <li key={task.id} className="flex min-h-14 items-center gap-4 px-5 py-1.5">
              {mayTick(task) ? (
                <PrepTick
                  orgSlug={orgSlug}
                  taskId={task.id}
                  done={done}
                  label={tf("prep.markAs", { name: task.name, status: tf("statuses.done") })}
                />
              ) : (
                <>
                  <TickMark done={done} />
                  <span className="sr-only">
                    {tf(`statuses.${task.status as "to_do" | "doing" | "done"}`)}
                  </span>
                </>
              )}
              <p className="min-w-0 flex-1 break-words">
                <span className="font-semibold">{task.name}</span>{" "}
                <span className="text-muted-foreground">
                  {[
                    task.quantity !== null
                      ? `${Number(task.quantity)} ${tf(`units.${task.unit as (typeof PREP_UNITS)[number]}`)}`
                      : null,
                    task.period ? tf(`periods.${task.period}`) : null,
                    task.status === "doing" ? tf("statuses.doing") : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </p>
              <span className="text-muted-foreground shrink-0">
                {who || (task.assigned_to ? "" : tf("prep.nobodyYet"))}
              </span>
            </li>
          );
        })
      ) : (
        <ListRow
          href={href}
          title={
            data.failed && !data.prep
              ? t("noData")
              : t(data.prep ? "cards.prep.none" : "cards.prep.empty")
          }
        />
      )}
    </ListRows>
  );
}

/** The day's other figures, one row each: what it is, a quiet line and the figure on the right. */
function Figures({
  kind,
  data,
  t,
  base,
  everyone,
  dishes,
  records,
  settings,
}: BoxProps & {
  kind: HubKind;
  /** They see every department's shifts at this property. */
  everyone: boolean;
  /** Whether they may open the dish editor; everyone else gets the allergen pages. */
  dishes: boolean;
  /** Whether they may open the inspection pack, as on the home. */
  records: boolean;
  settings?: string;
}) {
  const card = (c: HubCard) => data.plan.cards.includes(c);
  const kpi = (k: HubKpi) => data.plan.kpis.includes(k);
  const bold = (value: React.ReactNode, alert = false) => (
    <span className={cn("shrink-0 font-bold", alert && "text-(--danger-text)")}>{value}</span>
  );
  const none = t("noData");
  const line = (parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" · ");
  const allergens = kind === "bar" ? "drinksAllergens" : "allergens";

  const rows = [
    kpi("covers") ? (
      <ListRow key="covers" title={t("kpis.covers")} trailing={bold(data.covers ?? none)} />
    ) : null,
    ...(["bookings", "till"] as const).map((k) =>
      kpi(k) ? (
        <ListRow
          key={k}
          href={settings}
          title={t(`kpis.${k}`)}
          meta={settings ? t("setUp") : undefined}
          trailing={bold(t("notConnected"))}
        />
      ) : null,
    ),
    kind === "bar" && card("checks") && data.checks ? (
      <ListRow
        key="checks"
        href={`${base}/checklists`}
        title={t("cards.barChecks.title")}
        meta={data.checks.summary.total ? undefined : t("noneDue")}
        trailing={bold(ofTotal(t, data.checks.summary))}
      />
    ) : null,
    card("deliveries") ? (
      <ListRow
        key="deliveries"
        href={kind === "bar" ? `${base}/stock/deliveries` : `${base}/food-safety/deliveries`}
        title={t("cards.deliveries.title")}
        fullTitle
        meta={
          data.deliveries?.length
            ? data.deliveries.map((d) => `${d.label}, ${formatClock(d.at)}`).join(" · ")
            : data.failed
              ? none
              : t("cards.deliveries.empty")
        }
        trailing={bold(data.deliveries?.length ?? none)}
      />
    ) : null,
    card("cleaning") ? (
      <ListRow
        key="cleaning"
        href={`${base}/food-safety/cleaning`}
        title={t("cards.cleaning.title")}
        tone={data.cleaning?.problem ? "danger" : "accent"}
        meta={
          data.cleaning?.problem
            ? t("missed", { count: data.cleaning.problem })
            : data.cleaning && !data.cleaning.total && !data.failed
              ? t("noneDue")
              : undefined
        }
        trailing={bold(data.cleaning ? ofTotal(t, data.cleaning) : none)}
      />
    ) : null,
    kind !== "bar" && card("stock") ? (
      <ListRow
        key="stock"
        href={`${base}/stock`}
        title={t("cards.stock.title")}
        fullTitle
        meta={
          data.stock?.length
            ? data.stock.map((s) => `${s.name}, ${t("onHand", { count: s.on_hand })}`).join(" · ")
            : data.failed
              ? none
              : t("cards.stock.empty")
        }
        trailing={bold(data.stock?.length ?? none)}
      />
    ) : null,
    card("issues") ? (
      <ListRow
        key="issues"
        href={`${base}/issues`}
        title={t("cards.issues.title")}
        meta={data.issues?.length || data.failed ? undefined : t("cards.issues.empty")}
        trailing={bold(data.issues?.length ?? none)}
      />
    ) : null,
    card("team") ? (
      <ListRow
        key="team"
        href={`${base}/rota`}
        title={t("cards.team.title")}
        fullTitle
        meta={line([
          t(everyone ? "cards.team.description" : "cards.team.descriptionOwn"),
          data.team && t("cards.team.body", { people: data.team.people, shifts: data.team.shifts }),
          data.team?.open ? t("openShifts", { count: data.team.open }) : null,
        ])}
        trailing={bold(data.team?.people ?? none)}
      />
    ) : null,
    card("events") ? (
      <ListRow
        key="events"
        href={`${base}/events`}
        title={t(kind === "bar" ? "cards.eventsTonight.title" : "cards.events.title")}
        fullTitle
        meta={
          data.events?.length
            ? data.events
                .map(
                  (e) =>
                    `${formatClock(e.starts_at)} ${e.title}, ${t("guests", { count: e.guests })}`,
                )
                .join(" · ")
            : data.failed
              ? none
              : t("cards.events.empty")
        }
        trailing={bold(data.events?.length ?? none)}
      />
    ) : null,
    card("recipes") ? (
      <ListRow
        key="recipes"
        href={`${base}/allergens${dishes ? "/dishes" : ""}`}
        title={t("cards.recipes.title")}
        fullTitle
        meta={line([
          data.recipes
            ? t("cards.recipes.body", {
                approved: data.recipes.approved,
                total: data.recipes.total,
                waiting: data.recipes.total - data.recipes.approved,
              })
            : none,
          t("cards.recipes.note"),
        ])}
      />
    ) : null,
    card("refusals") ? (
      <ListRow
        key="refusals"
        href={`${base}/bar/refusals`}
        title={t("cards.refusals.title")}
        fullTitle
        meta={line([
          data.refusals === null
            ? none
            : t(data.refusalsOwn ? "cards.refusals.bodyOwn" : "cards.refusals.body", {
                count: data.refusals,
              }),
          t("cards.refusals.note"),
        ])}
        trailing={bold(data.refusals ?? none)}
      />
    ) : null,
    card("haccp") ? (
      <ListRow
        key="haccp"
        href={`${base}/food-safety/haccp`}
        title={t("cards.haccp.title")}
        fullTitle
        meta={`${t("cards.haccp.body")} ${t("cards.haccp.note")}`}
      />
    ) : null,
    card("haccp") && records ? (
      <ListRow
        key="records"
        href={`${base}/food-safety/records`}
        title={t("cards.haccp.records")}
      />
    ) : null,
    card("allergens") ? (
      <li key="allergens">
        <ListRow
          href={`${base}/allergens/chart`}
          title={t(`cards.${allergens}.title`)}
          fullTitle
          meta={t(`cards.${allergens}.body`)}
        />
        <div className="px-5 pt-1 pb-4">
          <Alert tone="warning" live={false}>
            {t("allergenDisclaimer")}
          </Alert>
        </div>
      </li>
    ) : null,
  ].filter((r) => r !== null);

  if (!rows.length) return null;
  return (
    <ListRows tone={kind === "kitchen" ? "cream" : "mauve"} title={t("figures")}>
      {rows}
    </ListRows>
  );
}
