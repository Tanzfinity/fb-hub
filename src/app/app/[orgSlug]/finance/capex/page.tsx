import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { DateSteps } from "@/components/ui/date-steps";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { ownedTotals } from "@/modules/finance/assets";
import { yearName } from "@/modules/finance/budget";
import { capexView } from "@/modules/finance/capex-page";
import { besideWords, lifeWords, overUnder } from "@/modules/finance/capex-words";
import { BillsKept } from "@/modules/finance/components/bills-kept";
import { Answer, type Headline } from "@/modules/finance/components/dash/headline";
import { DownloadMenu } from "@/modules/finance/components/download-menu";
import { FigureTable, type FigureRow } from "@/modules/finance/components/figure-table";
import { MonthBar } from "@/modules/finance/components/month-bar";
import { pounds } from "@/modules/finance/dash-words";
import { addMonths, formatMonth, monthOf } from "@/modules/finance/months";
import { capexGate } from "@/modules/finance/open";
import type { Say } from "@/modules/finance/pl-words";
import { loadOwned, loadPurchases, type PurchaseItem } from "@/modules/finance/purchase-load";
import { isGoing, mostOver, restOfBudget, yearOfPurchases } from "@/modules/finance/purchases";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.capex");
  return { title: t("title") };
}

/** Of what the business owns, the newest: the rest has its own page. */
const SHOWN = 4;

/** The big purchases of a year beside the approved budget, those that wait for a decision, and what the business owns (drawing 1). */
export default async function CapexPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/capex">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.capex");
  const td = await getTranslations("common.dates");
  const say = (await getTranslations("finance")) as unknown as Say;
  const base = `/app/${ws.organisation.slug}/finance/capex`;
  const gate = await capexGate(ws, { title: t("title"), next: base });
  if (gate) return gate;

  const { places, place, year, nameOf, mayAsk } = await capexView(ws, sp);
  if (!places.length && !year.whole)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <FinanceTabs ws={ws} />
        <EmptyState title={say("noProperty")} />
      </div>
    );
  const [rows, owned] = await Promise.all([
    loadPurchases(ws, place, year.year),
    year.assets_from ? loadOwned(ws, place) : [],
  ]);
  const name = yearName(year.year);
  const placeName = (id: string | null) =>
    id === null ? say("wholeBusiness") : (nameOf(id) ?? say("propertyLabel"));
  const here = place ? placeName(place) : t("everyProperty");
  const meta = (r: Pick<PurchaseItem, "location_id" | "kind">) =>
    t("list.meta", { place: placeName(r.location_id), kind: t(`kinds.${r.kind}`) });
  const at = (to: string) => `${base}?year=${to}&property=${place ?? "all"}`;

  const sum = yearOfPurchases(rows, year.total);
  const most = mostOver(rows);
  const rest = restOfBudget(rows, year.total);
  const going = rows.filter(isGoing);
  const waiting = rows.filter((r) => r.stage === "asked" || r.more_pence !== null);
  const drafts = rows.filter((r) => r.stage === "draft");
  const stopped = rows.filter(
    (r) => r.stage === "refused" || (r.stage === "cancelled" && !isGoing(r)),
  );
  const planned = year.items.filter((i) => !i.purchase_id);

  const figures: Headline[] = [
    year.total === null
      ? {
          key: "budget",
          label: t("figures.budget", { year: name }),
          value: t("figures.budgetNone"),
          note: t(year.whole_budget ? "figures.budgetWhole" : "figures.budgetNoneNote"),
        }
      : {
          key: "budget",
          label: t("figures.budget", { year: name }),
          value: pounds(year.total),
          note: year.without
            ? t("figures.budgetWithout", { count: year.without })
            : t("figures.budgetNote"),
        },
    {
      key: "expected",
      label: t("figures.expected"),
      value: pounds(sum.agreed),
      note: t("figures.expectedNote"),
    },
    sum.paid === null || !year.payments_from
      ? {
          key: "paid",
          label: t("figures.paid"),
          value: t("figures.paidNone"),
          note: t("figures.paidNoneNote"),
        }
      : {
          key: "paid",
          label: t("figures.paid"),
          value: pounds(sum.paid),
          note: t("figures.paidNote"),
        },
    ...(sum.over === null
      ? []
      : [
          {
            key: "over",
            label: t(sum.over > 0 ? "figures.over" : "figures.under"),
            value: pounds(Math.abs(sum.over)),
            ...(sum.over > 0 && most
              ? {
                  against: {
                    words: t("figures.overNote", { name: most.name }),
                    tone: "bad" as const,
                  },
                }
              : { note: t("figures.underNote") }),
          },
        ]),
    {
      key: "waiting",
      label: t("figures.waiting"),
      value: pounds(sum.waiting),
      note: t("figures.waitingNote", { count: sum.waitingCount }),
    },
  ];

  const row = (r: PurchaseItem, group?: string): FigureRow => {
    const beside = besideWords(say, r);
    return {
      key: r.id,
      name: r.name,
      href: `${base}/${r.id}`,
      note: meta(r),
      group,
      cells: [
        { value: t(`stages.${r.stage}`) },
        { value: r.budget_pence === null ? t("list.notInBudget") : pounds(r.budget_pence) },
        { value: pounds(r.expected_pence) },
        { value: beside.words, tone: beside.tone },
        { value: r.paid_pence === null ? t("figures.paidNone") : pounds(r.paid_pence) },
      ],
    };
  };
  const now = going.filter((r) => !r.earlier);
  const earlier = going.filter((r) => r.earlier);
  const total = sum.over === null ? null : overUnder(say, sum.over);
  const table: FigureRow[] = [
    ...now.map((r) => row(r)),
    ...(rest && now.length
      ? [
          {
            key: "rest",
            name: t(rest > 0 ? "list.rest" : "list.overSpent"),
            note: rest > 0 ? t("list.restNote") : undefined,
            cells: [
              { value: "" },
              { value: pounds(rest) },
              { value: "" },
              { value: "" },
              { value: "" },
            ],
          },
        ]
      : []),
    ...(now.length
      ? [
          {
            key: "total",
            name: t("list.total"),
            strong: true,
            cells: [
              { value: "" },
              { value: year.total === null ? t("figures.budgetNone") : pounds(year.total) },
              { value: pounds(sum.agreed) },
              { value: total?.words ?? "", tone: total?.tone },
              {
                value:
                  sum.paid === null || !year.payments_from
                    ? t("figures.paidNone")
                    : pounds(sum.paid),
              },
            ],
          },
        ]
      : []),
    ...earlier.map((r, i) => row(r, i ? undefined : t("list.earlier"))),
  ];
  const month = monthOf(londonToday());
  const thisYear = year.year <= month && month < addMonths(year.year, 12);
  const { count } = ownedTotals(owned);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description", { place: here, year: name })}
        actions={
          <>
            <DownloadMenu
              href={`${base}/download?what=purchases&year=${year.year}&property=${place ?? "all"}`}
              name={t("download")}
            />
            {mayAsk ? (
              <Button asChild>
                <Link href={`${base}/new?year=${year.year}${place ? `&property=${place}` : ""}`}>
                  {t("ask")}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <FinanceTabs ws={ws} />
      <BillsKept ws={ws} at="capex" />
      <MonthBar
        steps={
          <DateSteps
            as="h2"
            previous={{ href: at(addMonths(year.year, -12)), label: td("previousYear") }}
            next={{ href: at(addMonths(year.year, 12)), label: td("nextYear") }}
            now={thisYear ? null : { href: at(month), label: td("thisYear") }}
          >
            {name}
          </DateSteps>
        }
        properties={[
          { value: "all", label: t("everyProperty") },
          ...places.map((p) => ({ value: p.id, label: p.name })),
        ].filter((_, i) => places.length > 1 || i > 0)}
        property={place ?? "all"}
        hidden={{ year: year.year }}
      />
      <Answer figures={figures} />
      <TintBox
        heading="h2"
        tone="mauve"
        title={t("list.title", { year: name })}
        count={now.length ? t("list.count", { count: sum.agreedCount }) : undefined}
      >
        {table.length ? (
          <FigureTable
            label={t("list.title", { year: name })}
            columns={[
              t("list.purchase"),
              t("list.stage"),
              t("list.budget"),
              t("list.expected"),
              t("list.difference"),
              t("list.paid"),
            ]}
            rows={table}
          />
        ) : (
          <BoxBody>
            <p>{t("list.none", { year: name })}</p>
          </BoxBody>
        )}
      </TintBox>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        {waiting.length ? (
          <ListRows title={t("waiting.title")} count={waiting.length} tone="peach">
            {waiting.map((r) => (
              <ListRow
                key={r.id}
                href={`${base}/${r.id}`}
                fullTitle
                phoneFit
                title={r.stage === "asked" ? r.name : t("waiting.more", { name: r.name })}
                meta={r.budget_pence === null ? `${meta(r)}. ${t("list.notInBudget")}` : meta(r)}
                trailing={
                  <span className="shrink-0 font-bold tabular-nums">
                    {pounds(r.stage === "asked" ? r.cost_pence : r.more_pence!)}
                  </span>
                }
              />
            ))}
          </ListRows>
        ) : null}
        {planned.length ? (
          <ListRows title={t("planned.title")} count={planned.length} tone="cream">
            {planned.map((i) => (
              <ListRow
                key={i.id}
                href={mayAsk ? `${base}/new?item=${i.id}&year=${year.year}` : undefined}
                fullTitle
                title={i.name}
                meta={`${placeName(i.location_id)}. ${formatMonth(i.month)}`}
                trailing={
                  <span className="shrink-0 font-bold tabular-nums">{pounds(i.amount_pence)}</span>
                }
              />
            ))}
          </ListRows>
        ) : null}
        {drafts.length || stopped.length ? (
          <ListRows title={t("others.title")} count={drafts.length + stopped.length} tone="mauve">
            {[...drafts, ...stopped].map((r) => (
              <ListRow
                key={r.id}
                href={`${base}/${r.id}`}
                fullTitle
                phoneFit
                title={r.name}
                meta={`${meta(r)}. ${pounds(r.cost_pence)}`}
                trailing={<span className="shrink-0 font-bold">{t(`stages.${r.stage}`)}</span>}
              />
            ))}
          </ListRows>
        ) : null}
      </div>
      <TintBox
        heading="h2"
        tone="cream"
        title={t("owned.title")}
        count={count > SHOWN ? t("owned.count", { shown: SHOWN, all: count }) : count || undefined}
        action={
          year.assets_from ? (
            <Link
              href={`${base}/items?property=${place ?? "all"}`}
              className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
            >
              {t("owned.all")}
            </Link>
          ) : undefined
        }
      >
        {!year.assets_from ? (
          <BoxBody>
            <p>{t("owned.off")}</p>
            {can(ws, "finance.view") && can(ws, "finance.manage") && year.whole ? (
              <Link
                href={`/app/${ws.organisation.slug}/finance/setup?step=owned`}
                className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
              >
                {t("owned.setup")}
              </Link>
            ) : null}
          </BoxBody>
        ) : count ? (
          <FigureTable
            label={t("owned.title")}
            columns={[
              t("owned.item"),
              t("owned.value", { month: formatMonth(month) }),
              t("owned.cost"),
              t("owned.inUse"),
              t("owned.left"),
            ]}
            rows={owned
              .filter((o) => o.gone_on === null)
              .slice(0, SHOWN)
              .map((o) => ({
                key: o.id,
                name: o.name,
                note: placeName(o.location_id),
                cells: [
                  { value: pounds(o.value_pence) },
                  { value: pounds(o.cost_pence) },
                  { value: formatDate(o.in_use_from) },
                  { value: o.months_left ? lifeWords(say, o.months_left) : t("owned.written") },
                ],
              }))}
          />
        ) : (
          <BoxBody>
            <p>{t("owned.none")}</p>
          </BoxBody>
        )}
      </TintBox>
      <p className="text-muted-foreground text-sm">{t("foot")}</p>
    </div>
  );
}
