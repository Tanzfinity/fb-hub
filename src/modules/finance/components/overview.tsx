import { ChefHat, Coins, TrendingUp, Users } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { StatTile, StatTileRow } from "@/components/ui/stat-tile";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { can, type Workspace } from "@/core/tenancy";
import { addDays, formatDate, formatDateTime } from "@/core/time";
import { loadBudgets, loadPlan } from "../budget-load";
import { loadBills, loadMonth, refreshMonth } from "../data";
import { foodMargin } from "../key-figures";
import { unitWords } from "../key-words";
import { gapsOf, monthGaps } from "../month-gaps";
import { addMonths, formatMonth } from "../months";
import {
  dueSoon,
  groupOf,
  againstOf,
  businessOwn,
  overviewRows,
  placeStatus,
  type OverviewRow,
  type PlaceStatus,
} from "../overview";
import { amountWords, formatShare, shareWords, unenteredWords, type Say } from "../pl-words";
import { buildView, type PlView } from "../profit-loss";
import { loadView } from "../profit-loss-load";
import { WHOLE_BUSINESS } from "../schemas";
import { locationsIn, type FinanceSetup } from "../setup";
import { FigureTable, type FigureCell } from "./figure-table";
import { HiddenWhy } from "./hidden-why";

/** How many days ahead a bill is "coming up", and how many months back it may have been entered. */
const DAYS_AHEAD = 30;
const MONTHS_BACK = 6;
/** As many as fit beside the month; the rest are counted. */
const BILLS = 6;

const STATUS_TONE: Record<PlaceStatus, React.ComponentProps<typeof Badge>["tone"]> = {
  not_over: "neutral",
  hidden: "neutral",
  budget_hidden: "neutral",
  incomplete: "neutral",
  no_budget: "neutral",
  wages_high: "warning",
  wages_share: "warning",
  below: "warning",
  on_budget: "success",
};

type Place = { id: string; name: string; view: PlView; plan: PlView | null; status: PlaceStatus };

/** The month at a glance (picture 1), all of it from the rows and the view of the profit and loss, so it hides the same. */
export async function Overview({
  ws,
  setup,
  place,
  month,
  now,
  today,
}: {
  ws: Workspace;
  setup: FinanceSetup;
  place: string | null;
  month: string;
  now: string;
  today: string;
}) {
  const t = (await getTranslations("finance")) as unknown as Say;
  const seesPay = setup.sees_pay;
  const span = { from: month, to: month };
  const properties = locationsIn(setup, month);
  const shown = place === null ? properties : properties.filter((l) => l.id === place);
  // Before anything reads the month: the database works on one month of a business at a time.
  await refreshMonth(ws, setup, month);
  const [loaded, plan, gaps, plans, budgets, bills] = await Promise.all([
    loadView(ws, setup, place, span),
    loadPlan(ws, place, span, { seesPay, part: null }),
    loadMonth(ws, setup, month),
    place === null
      ? Promise.all(shown.map((l) => loadPlan(ws, l.id, span, { seesPay, part: null })))
      : [],
    can(ws, "finance.approve_budget") ? loadBudgets(ws) : [],
    loadBills(ws, place, addMonths(now, -MONTHS_BACK), addMonths(now, 1)),
  ]);
  if (!loaded || !gaps) return <Alert tone="warning">{t("busy")}</Alert>;
  const { data, view } = loaded;
  const open = month >= now;
  const words = formatMonth(month);
  const base = `/app/${ws.organisation.slug}/finance`;
  const query = `month=${month.slice(0, 7)}&property=${place ?? "all"}`;
  const asked = gapsOf(monthGaps(setup, gaps, month), place);
  const places: Place[] = asked.whole
    ? []
    : shown.map((l, i) => {
        const own =
          place === null
            ? buildView(
                data.rows.filter((r) => r.locationId === l.id),
                { place: l.id, seesPay, open, inUse: () => [l.id] },
              )
            : view;
        const beside = (place === null ? plans[i]?.view : plan?.view) ?? null;
        return {
          id: l.id,
          name: l.name,
          view: own,
          plan: beside,
          status: placeStatus(own, beside, open),
        };
      });
  const own = place === null && !asked.whole ? businessOwn(data.rows, seesPay) : null;
  const nameOf = (id: string | null) =>
    id === null ? t("wholeBusiness") : (properties.find((l) => l.id === id)?.name ?? "");
  const covered = (id: string | null) => place === null || id === place;

  const needs = [
    ...[null, ...properties.map((l) => l.id)]
      .flatMap((id) =>
        covered(id) && asked.counts.has(id) ? [[id, asked.counts.get(id)!] as const] : [],
      )
      .map(([id, count]) => ({
        key: `missing-${id}`,
        href: "#missing",
        title: t("overview.missing"),
        meta: t("overview.missingMeta", { place: nameOf(id) }),
        word: t("overview.missingCount", { count }),
        tone: "warning" as const,
      })),
    ...places
      .filter((p) => p.status === "wages_high")
      .map((p) => {
        const { pence } = againstOf("wages", groupOf(p.view, "wages"), groupOf(p.plan!, "wages"));
        return {
          key: `wages-${p.id}`,
          href: `${base}/profit-and-loss?month=${month.slice(0, 7)}&property=${p.id}`,
          title: t("overview.wagesOver"),
          meta: t("overview.wagesOverMeta", { place: p.name, month: words }),
          word:
            pence !== null
              ? t("overview.against.over", { amount: formatPence(pence) })
              : t("overview.status.wages_high"),
          tone: "danger" as const,
        };
      }),
    ...places
      .filter((p) => p.status === "wages_share")
      .map((p) => ({
        key: `share-${p.id}`,
        href: `${base}/profit-and-loss?month=${month.slice(0, 7)}&property=${p.id}`,
        title: t("overview.wagesShare"),
        meta: t("overview.wagesShareMeta", { place: p.name, month: words }),
        word: t("overview.wagesShareWord", {
          share: shareWords(t, groupOf(p.view, "wages")),
          budget: shareWords(t, groupOf(p.plan!, "wages")),
        }),
        tone: "warning" as const,
      })),
    ...budgets
      .filter((b) => b.status === "sent" && covered(b.location_id))
      .map((b) => ({
        key: b.id,
        href: `${base}/budgets/${b.id}`,
        title: t("overview.approve"),
        meta: t("overview.approveMeta", { name: b.name, place: nameOf(b.location_id) }),
        word: t("overview.approveWord"),
        tone: "warning" as const,
      })),
    ...(!open &&
    asked.complete &&
    gaps.current &&
    can(ws, "finance.bills") &&
    data.months.some((m) => m.status !== "locked" && (seesPay || m.totals !== "ended"))
      ? [
          {
            key: "close",
            href: `${base}/profit-and-loss?${query}#close-month`,
            title: t("overview.close"),
            meta: t("overview.closeMeta", { month: words }),
            word: t("overview.closeWord"),
            tone: "warning" as const,
          },
        ]
      : []),
  ];
  const due = dueSoon(bills, today, addDays(today, DAYS_AHEAD));

  return (
    <div className="flex flex-col gap-5">
      {data.current ? null : <Alert tone="warning">{t("pl.stale")}</Alert>}
      <HiddenWhy
        t={t}
        views={[view, plan?.view, own, ...places.flatMap((p) => [p.view, p.plan])]}
      />
      <Strip {...{ t, view, plan: plan?.view ?? null, open }} />
      <p className="text-muted-foreground text-sm">
        {[
          plan ? open && t("overview.open") : t("overview.noBudget"),
          data.workedOutAt && t("pl.asOf", { when: formatDateTime(data.workedOutAt) }),
        ]
          .filter(Boolean)
          .join(" ")}
      </p>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          <TintBox
            heading="h2"
            tone="mauve"
            title={t("overview.profitTitle", { month: words })}
            count={view.estimate ? t("overview.estimate") : undefined}
          >
            <ProfitTable {...{ t, view, plan: plan?.view ?? null, open, words }} />
            <p className="border-border border-t px-5 py-1">
              <Link
                href={`${base}/profit-and-loss?${query}`}
                className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
              >
                {t("overview.openProfit")}
              </Link>
            </p>
          </TintBox>
          {place === null && properties.length > 0 ? (
            <TintBox
              heading="h2"
              tone="cream"
              title={t("overview.propertiesTitle")}
              count={asked.whole ? undefined : places.length}
            >
              {asked.whole ? (
                <BoxBody>
                  <p>{t("overview.propertiesAccounts")}</p>
                </BoxBody>
              ) : (
                <PropertiesTable t={t} places={places} own={own} />
              )}
            </TintBox>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {needs.length ? (
            <ListRows title={t("overview.needsTitle")} count={needs.length} tone="peach">
              {needs.map((n) => (
                <ListRow
                  key={n.key}
                  href={n.href}
                  title={n.title}
                  meta={n.meta}
                  status={{ label: n.word, tone: n.tone }}
                  fullTitle
                  phoneFit
                />
              ))}
            </ListRows>
          ) : (
            <TintBox heading="h2" tone="peach" title={t("overview.needsTitle")}>
              <BoxBody>
                <p>{t("overview.needsNone", { month: words })}</p>
              </BoxBody>
            </TintBox>
          )}
          {due.length ? (
            <ListRows title={t("overview.comingTitle")} count={due.length} tone="cream">
              {due.slice(0, BILLS).map((b) => (
                <ListRow
                  key={b.id}
                  href={`${base}/costs?month=${b.from_month.slice(0, 7)}&property=${b.location_id ?? WHOLE_BUSINESS}&bill=${b.id}`}
                  title={b.supplier_name}
                  meta={t("overview.due", {
                    date: formatDate(b.due_date!),
                    place: nameOf(b.location_id),
                  })}
                  trailing={formatPence(b.net_pence + b.vat_pence)}
                  fullTitle
                  phoneFit
                />
              ))}
            </ListRows>
          ) : (
            <TintBox heading="h2" tone="cream" title={t("overview.comingTitle")}>
              <BoxBody>
                <p>{t("overview.comingNone")}</p>
              </BoxBody>
            </TintBox>
          )}
          <p className="text-muted-foreground text-sm">
            {[
              due.length > BILLS && t("overview.comingMore", { count: due.length - BILLS }),
              t("overview.comingNote"),
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
        </div>
      </div>
    </div>
  );
}

function Strip({
  t,
  view,
  plan,
  open,
}: {
  t: Say;
  view: PlView;
  plan: PlView | null;
  open: boolean;
}) {
  const [sales, wages, ebitda] = (["sales", "wages", "ebitda"] as const).map((k) =>
    groupOf(view, k),
  );
  const budget = plan && groupOf(plan, "sales");
  const wagesPlan = plan && groupOf(plan, "wages");
  const against = budget && !open ? againstOf("sales", sales, budget) : null;
  const beside =
    budget?.pence == null
      ? undefined
      : open
        ? t("overview.budgetMonth", { amount: formatPence(budget.pence) })
        : against?.pence == null
          ? t("overview.budget", { amount: formatPence(budget.pence) })
          : against.pence === 0
            ? t("overview.onBudget")
            : t(against.pence > 0 ? "overview.above" : "overview.under", {
                amount: formatPence(Math.abs(against.pence)),
              });
  const food = foodMargin(view, plan);
  const share = (v: { value: number | null } | null) =>
    v?.value == null ? undefined : t("overview.budget", { amount: unitWords("bp", v.value) });
  return (
    <Card className="p-0">
      <StatTileRow>
        <StatTile
          icon={Coins}
          label={t("overview.tiles.sales")}
          value={amountWords(t, sales)}
          footnote={beside}
        />
        <StatTile
          icon={TrendingUp}
          label={t("overview.tiles.ebitda")}
          value={amountWords(t, ebitda)}
          footnote={
            ebitda.unentered.length
              ? unenteredWords(t, ebitda.unentered)
              : ebitda.margin === "known"
                ? t("overview.ofSales", { share: formatShare(ebitda.marginBp!) })
                : undefined
          }
        />
        <StatTile
          icon={Users}
          label={t("overview.tiles.wages")}
          value={wages.word === "hidden" ? t("pl.words.hidden") : shareWords(t, wages)}
          footnote={
            wages.unentered.length
              ? unenteredWords(t, wages.unentered)
              : share(wagesPlan && { value: wagesPlan.marginBp })
          }
        />
        {food.now.why?.key === "no_sales" ? null : (
          <StatTile
            icon={ChefHat}
            label={t("overview.tiles.food")}
            value={
              food.now.value === null ? t("pl.words.incomplete") : unitWords("bp", food.now.value)
            }
            footnote={
              food.now.value !== null && food.unentered.length
                ? unenteredWords(t, food.unentered)
                : share(food.plan)
            }
          />
        )}
      </StatTileRow>
    </Card>
  );
}

const TONES = { better: "good", worse: "bad", same: "quiet" } as const;
/** "£4,400.00 above", "£900.00 over": colour is never the only sign. */
function againstCell(t: Say, r: OverviewRow): FigureCell {
  const { pence, verdict } = r.against!;
  if (pence === null || verdict === null)
    return {
      value: t(
        r.now.word === "hidden" || r.plan?.word === "hidden"
          ? "pl.words.hidden"
          : r.now.unentered.length
            ? "overview.against.unentered"
            : "overview.against.unknown",
      ),
      tone: "quiet",
    };
  const profit = r.key === "sales" || r.key === "ebitda";
  const key =
    pence === 0 ? "same" : profit ? (pence > 0 ? "above" : "under") : pence > 0 ? "over" : "less";
  return {
    value: t(`overview.against.${key}`, { amount: formatPence(Math.abs(pence)) }),
    tone: TONES[verdict],
  };
}

function ProfitTable({
  t,
  view,
  plan,
  open,
  words,
}: {
  t: Say;
  view: PlView;
  plan: PlView | null;
  open: boolean;
  words: string;
}) {
  return (
    <FigureTable
      more
      label={t("overview.profitTitle", { month: words })}
      columns={[
        t("pl.line"),
        t(view.estimate ? "overview.estimate" : "overview.actual"),
        ...(plan ? [t("pl.budget.column")] : []),
        ...(plan && !open ? [t("pl.budget.against")] : []),
      ]}
      rows={overviewRows(view, plan, open).map((r) => ({
        key: r.key,
        name: t(`pl.rows.${r.key}`),
        strong: r.key === "ebitda",
        note:
          [
            r.key === "ebitda" &&
              r.now.missing.length &&
              t("pl.meta.missingLines", {
                lines: r.now.missing.map((k) => t(`lines.${k}`)).join(", "),
              }),
            r.now.unentered.length && unenteredWords(t, r.now.unentered),
          ]
            .filter(Boolean)
            .join(" ") || undefined,
        cells: [
          { value: amountWords(t, r.now) },
          ...(plan ? [{ value: r.plan ? amountWords(t, r.plan) : t("pl.budget.absent") }] : []),
          ...(r.against ? [againstCell(t, r)] : []),
        ],
      }))}
    />
  );
}

function PropertiesTable({ t, places, own }: { t: Say; places: Place[]; own: PlView | null }) {
  const rows = [
    ...places.map((p) => ({
      key: p.id,
      name: p.name,
      view: p.view,
      last: <Badge tone={STATUS_TONE[p.status]}>{t(`overview.status.${p.status}`)}</Badge>,
    })),
    // Without it the properties would not add up to the EBITDA above.
    ...(own
      ? [{ key: "own", name: t("overview.own"), view: own, last: t("overview.ownWord") }]
      : []),
  ];
  return (
    <FigureTable
      label={t("overview.propertiesTitle")}
      columns={["property", "sales", "wages", "ebitda", "statusLabel"].map((k) =>
        t(`overview.${k}`),
      )}
      rows={rows.map((p) => {
        const wages = groupOf(p.view, "wages");
        return {
          key: p.key,
          name: p.name,
          cells: [
            { value: amountWords(t, groupOf(p.view, "sales")) },
            { value: wages.word === "hidden" ? t("pl.words.hidden") : shareWords(t, wages) },
            { value: amountWords(t, groupOf(p.view, "ebitda")) },
            { value: p.last },
          ],
        };
      })}
    />
  );
}
